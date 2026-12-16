// Minimal typing for javascript-lp-solver (no bundled types). Only what milp.ts uses.
declare module 'javascript-lp-solver' {
  export interface LpModel {
    optimize: string
    opType: 'max' | 'min'
    constraints: Record<string, { max?: number; min?: number; equal?: number }>
    variables: Record<string, Record<string, number>>
    ints?: Record<string, 1>
  }
  export interface LpResult {
    feasible: boolean
    result: number
    bounded: boolean
    isIntegral?: boolean
    [variable: string]: unknown
  }
  const solver: { Solve(model: LpModel): LpResult }
  export default solver
}
