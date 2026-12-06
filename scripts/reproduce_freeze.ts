
import { generateMap } from '../src/generators/generator';
import { createStrictTestProductionGenerationDependencies } from '../src/testing/productionGenerationDependencies';

console.log("Starting Reproduction Test (Ship/Freighter/MD)...");

const request: any = {
    seed: 'QWHJGV9K', // Seed from screenshot
    archetype: 'ship',
    subtype: 'freighter', // 'Cargo Freighter' -> 'freighter' usually
    styleProfile: 'utilitarian',
    sizeTier: 'md',
    loopiness: 0.5,
    danger: 0.3
};

const startTime = Date.now();
const result = generateMap(request, createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z'));
const endTime = Date.now();

console.log(`Generation took ${endTime - startTime}ms`);

if (!result.success) {
    console.error("Generation Failed:", result.issues);
} else if (result.map) {
    console.log("Generation Success!");
    console.log(`Rooms: ${result.map.decks[0].rooms.length}`);
    console.log(`Routes: ${result.map.decks[0].routes.length}`);
}
