/** Logistic σ(x) = 1 / (1 + e^{-x}) */
export function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

/** P(avoid obstacle) = σ(β · (skill − difficulty)) */
export function avoidProbability(skill: number, difficulty: number, beta: number): number {
  return sigmoid(beta * (skill - difficulty));
}
