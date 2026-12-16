import { randomBytes, randomInt } from 'node:crypto'
import type { Problem } from '../contract.js'

export class GameError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: Problem['error']['code'],
    message: string,
  ) {
    super(message)
  }
}

export function requireThat(
  condition: unknown,
  status: number,
  code: Problem['error']['code'],
  message: string,
): asserts condition {
  if (!condition) throw new GameError(status, code, message)
}

export interface Clock {
  now(): number
}
// Ancrer l'heure publique une fois, puis avancer sur l'horloge monotone.
const origin = Date.now() - performance.now()
export const clock: Clock = { now: () => Math.floor(origin + performance.now()) }
export const token = () => randomBytes(32).toString('base64url')
export const digits = (length: number) =>
  randomInt(10 ** length)
    .toString()
    .padStart(length, '0')

// Le hasard de la simulation est reproductible. Les identifiants restent indépendants.
export class Random {
  constructor(private seed = randomInt(2 ** 32)) {}
  between(min: number, max: number) {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return min + Math.floor((this.seed / 2 ** 32) * (max - min + 1))
  }
}

export function nickname(name: string) {
  const clean = name.trim().normalize('NFC')
  requireThat(
    clean && [...clean].length <= 16 && !/[\p{Cc}\p{Cf}]/u.test(clean),
    400,
    'INVALID_REQUEST',
    'Choisis un pseudo de 1 à 16 caractères visibles.',
  )
  return clean
}
