import { generateMap } from '../src/generators/generator';
import { createStrictTestProductionGenerationDependencies } from '../src/testing/productionGenerationDependencies';

console.log('Testing Feature Generation...');

const result = generateMap({
    seed: 'test-features',
    archetype: 'ship',
    subtype: 'explorer',
    danger: 0.8 // High danger for more hazards
}, createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z'));

if (!result.success || !result.map) {
    console.error('Generation failed', result.issues);
    process.exit(1);
}

const rooms = result.map.decks.flatMap(deck => deck.rooms);
const roomsWithFeatures = rooms.filter(r => r.tags.length > 0);

console.log(`Generated ${rooms.length} rooms.`);
console.log(`${roomsWithFeatures.length} rooms have features.`);

roomsWithFeatures.slice(0, 10).forEach(r => {
    console.log(`[${r.type}] ${r.name}: ${r.tags.join(', ')}`);
});

if (roomsWithFeatures.length === 0) {
    console.error("No features generated! Check configuration.");
}
