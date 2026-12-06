import { generateMap } from '../src/generators/generator';
import { createStrictTestProductionGenerationDependencies } from '../src/testing/productionGenerationDependencies';

console.log("Starting Skeleton Generator Test (Capital/Grid)...");

const request: any = {
    seed: 'TEST_SEED_123',
    archetype: 'capital', // Testing Grid
    subtype: 'dreadnought',
    styleProfile: 'military',
    sizeTier: 'lg',
    loopiness: 0.5,
    danger: 0.5
};

const result = generateMap(request, createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z'));

if (!result.success) {
    console.error("Generation Failed:", result.issues);
    process.exit(1);
}

const map = result.map;
if (!map) {
    console.error("No map generated!");
    process.exit(1);
}

const deck = map.decks[0];
console.log(`Generated Deck with ${deck.rooms.length} rooms and ${deck.routes.length} corridors.`);

if (deck.rooms.length > 0) {
    console.log(`First Room: ${deck.rooms[0].name} (${deck.rooms[0].id})`);
    console.log(`Ports:`, JSON.stringify(deck.rooms[0].ports, null, 2));
}

// ASCII Visualization
const gridW = 80;
const gridH = 80;
const grid: string[][] = Array(gridH).fill(null).map(() => Array(gridW).fill('.'));

// Plot Rooms
deck.rooms.forEach(r => {
    if (r.geometry.kind !== 'rect') return;
    for (let y = 0; y < r.geometry.height / 1024; y++) {
        for (let x = 0; x < r.geometry.width / 1024; x++) {
            const gx = r.geometry.x / 1024 + x;
            const gy = r.geometry.y / 1024 + y;
            if (gx >= 0 && gx < gridW && gy >= 0 && gy < gridH) {
                grid[gy][gx] = 'R';
            }
        }
    }
});

// Plot Corridors (simplified)
deck.routes.forEach(c => {
    c.path.points.forEach(p => {
        const gx = Math.floor(p.position.x / 1024);
        const gy = Math.floor(p.position.y / 1024);
        if (gx >= 0 && gx < gridW && gy >= 0 && gy < gridH) {
            if (grid[gy][gx] === '.') {
                grid[gy][gx] = 'C';
            } else if (grid[gy][gx] === 'R') {
                grid[gy][gx] = 'X'; // Overlap
            }
        }
    });
});

// console.log("Map Layout Preview:");
// Print center crop of grid
const midY = Math.floor(gridH / 2);
const startY = Math.max(0, midY - 15);
const endY = Math.min(gridH, midY + 15);

/*
for (let y = startY; y < endY; y++) {
    console.log(grid[y].slice(0, 80).join(''));
}
*/

console.log("Test Complete.");
