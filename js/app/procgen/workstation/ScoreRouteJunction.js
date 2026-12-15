import { validateProjectJunctions } from './PhysicalJunctionProject.js';

export function createScoreStepJunction({ id, layoutHash, floorY, firstX = 208 } = {}) {
  const lastX = firstX + 48;
  return validateProjectJunctions([{ id, revision: 1, safetyVersion: 1,
    control: { x1: firstX, x2: lastX, y1: floorY, y2: floorY + 16 }, influence: { x1: firstX - 16, x2: lastX + 16, y1: floorY - 24, y2: floorY + 24 },
    ports: [{ id: 'in', role: 'inlet', position: { x: firstX - 14, y: floorY }, direction: 'right', support: [{ dx: 0, dy: 1, solid: true }] }, { id: 'out', role: 'outlet', position: { x: lastX + 14, y: floorY }, direction: 'right', support: [{ dx: 0, dy: 1, solid: true }] }],
    configurations: [{ id: 'direct', outletIds: ['out'], spans: Array.from({ length: 16 }, (_, row) => ({ y: floorY + row, x1: firstX, x2: lastX, solid: true })) },
      { id: 'stepped', outletIds: ['out'], spans: Array.from({ length: 16 }, (_, row) => { const x = firstX + 16 + (Math.ceil((16 - row) / 2) - 1) * 4; return [{ y: floorY + row, x1: firstX, x2: x, solid: false }, { y: floorY + row, x1: x, x2: lastX, solid: true }]; }).flat() }], requiredAssets: [layoutHash] }]);
}

// A finite return path with one active stop wall. The floor and left-hand
// turnaround belong to the scene. Only actual inlet/exit observations qualify travel.
export function createReturnJunction({ id = 'returns', firstX = 81, floorY = 72, branches = 3 } = {}) {
  if (![2, 3].includes(branches) || !Number.isSafeInteger(firstX) || firstX < 40 ||
      !Number.isSafeInteger(floorY) || floorY < 28) throw new Error('Use two or three exits, a whole-pixel first wall and an existing floor.');
  const walls = Array.from({ length: branches }, (_, index) => ({ x: firstX + index * 20, id: ['short', 'middle', 'long'][branches === 2 && index === 1 ? 2 : index] }));
  const port = (id, role, x, direction) => ({ id, role, direction, position: { x, y: floorY }, support: [{ dx: 0, dy: 0, solid: true }] });
  return validateProjectJunctions([{ id, revision: 1, safetyVersion: 1,
    control: { x1: firstX, x2: walls.at(-1).x + 1, y1: floorY - 12, y2: floorY },
    influence: { x1: firstX - 12, x2: walls.at(-1).x + 8, y1: floorY - 24, y2: floorY + 8 },
    ports: [port('approach', 'inlet', firstX - 10, 'right'), ...walls.map(wall => port(wall.id, 'outlet', wall.x - 3, 'left'))],
    configurations: walls.map(choice => ({ id: choice.id, outletIds: [choice.id],
      spans: Array.from({ length: 12 }, (_, row) => walls.map(wall =>
        ({ y: floorY - 12 + row, x1: wall.x, x2: wall.x + 1, solid: choice === wall }))).flat() }))
  }])[0];
}
