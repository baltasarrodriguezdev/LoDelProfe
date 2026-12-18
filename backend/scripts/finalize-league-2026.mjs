import { prisma } from '../dist/src/prisma/client.js';
import { confirmLeagueWinnerWithoutScore } from '../dist/src/services/league.service.js';

const slug = 'liga-suma-12-2026';
const results = [
  ['P1', 'Gaitan - Gonzalez', 'Mancinelli - Mancinelli', 'Gaitan - Gonzalez'],
  ['P2', 'Semperez - Sanchez', 'Grella - Scaglia', 'Grella - Scaglia'],
  ['P3', 'Vaca - Vaca', 'Vaca - Moyano', 'Vaca - Moyano'],
  ['P4', 'Vaca - Arrieta', 'Auger - Martinez', 'Vaca - Arrieta'],
  ['P5', 'Rodriguez Teruel - Ponce', 'Prunesti - Britos', 'Rodriguez Teruel - Ponce'],
  ['P6', 'Lencina - Giordano', 'Gregorio - Colombo', 'Lencina - Giordano'],
  ['P7', 'Demichelis - Demichelis', 'Moriconi - Baroni', 'Moriconi - Baroni'],
  ['P8', 'Lopez - Ceirano', 'Gonzalez - Gonzalez', 'Lopez - Ceirano'],
  ['C1', 'Gaitan - Gonzalez', 'Grella - Scaglia', 'Gaitan - Gonzalez'],
  ['C2', 'Vaca - Moyano', 'Vaca - Arrieta', 'Vaca - Arrieta'],
  ['C3', 'Rodriguez Teruel - Ponce', 'Lencina - Giordano', 'Rodriguez Teruel - Ponce'],
  ['C4', 'Moriconi - Baroni', 'Lopez - Ceirano', 'Lopez - Ceirano'],
  ['S1', 'Gaitan - Gonzalez', 'Vaca - Arrieta', 'Vaca - Arrieta'],
  ['S2', 'Rodriguez Teruel - Ponce', 'Lopez - Ceirano', 'Lopez - Ceirano'],
  ['F1', 'Vaca - Arrieta', 'Lopez - Ceirano', 'Vaca - Arrieta']
];

async function main() {
  const apply = process.argv.includes('--apply');
  const league = await prisma.leagueSeason.findUnique({ where: { slug } });
  if (!league) throw new Error(`No existe ${slug}`);
  const actor = await prisma.user.findFirst({ where: { role: 'SUPERADMIN' }, orderBy: { id: 'asc' }, select: { id: true } });
  if (apply && !actor) throw new Error('Falta un SUPERADMIN para registrar la auditoría.');
  for (const [code, expectedHome, expectedAway, winnerName] of results) {
    const match = await prisma.leagueMatch.findUnique({
      where: { leagueId_code: { leagueId: league.id, code } },
      include: { homePair: true, awayPair: true, sets: true }
    });
    if (!match) throw new Error(`Falta ${code}`);
    if (!apply && (!match.homePair || !match.awayPair)) {
      console.log(`${code}: participantes pendientes de rondas anteriores; esperado ${expectedHome} vs ${expectedAway}`);
      continue;
    }
    if (match.homePair?.displayName !== expectedHome || match.awayPair?.displayName !== expectedAway) {
      throw new Error(`${code}: participantes inesperados (${match.homePair?.displayName} vs ${match.awayPair?.displayName}).`);
    }
    const winnerId = winnerName === expectedHome ? match.homePairId : match.awayPairId;
    if (match.official) {
      if (match.winnerPairId !== winnerId) throw new Error(`${code} ya es oficial con otro ganador.`);
      console.log(`${code}: ya confirmado`);
      continue;
    }
    if (match.sets.length) throw new Error(`${code} tiene un marcador pendiente de revisión.`);
    if (apply) await confirmLeagueWinnerWithoutScore(match.id, winnerId, actor.id);
    console.log(`${code}: ${winnerName}${apply ? ' confirmado' : ' por confirmar'}`);
  }
  if (apply) {
    const pending = await prisma.leagueMatch.count({ where: { leagueId: league.id, official: false } });
    const final = await prisma.leagueMatch.findUnique({ where: { leagueId_code: { leagueId: league.id, code: 'F1' } } });
    const champion = final?.winnerPairId ? await prisma.leaguePair.findUnique({ where: { id: final.winnerPairId } }) : null;
    console.log(`Pendientes: ${pending}; campeón: ${champion?.displayName ?? 'sin confirmar'}`);
    if (pending !== 0) throw new Error('Quedan resultados sin confirmar; no cerrar la liga.');
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
