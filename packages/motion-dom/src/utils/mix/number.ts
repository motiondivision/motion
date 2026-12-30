import { sanitize } from "../../value/types/utils/sanitize"

/*
  Value in range from progress

  Given a lower limit and an upper limit, we return the value within
  that range as expressed by progress (usually a number from 0 to 1)

  So progress = 0.5 would change

  from -------- to

  to

  from ---- to

  E.g. from = 10, to = 20, progress = 0.5 => 15

  @param [number]: Lower limit of range
  @param [number]: Upper limit of range
  @param [number]: The progress between lower and upper limits expressed 0-1
  @return [number]: Value as calculated from progress within range (not limited within range)
*/
export const mixNumber = (from: number, to: number, progress: number) => {
    return from + (to - from) * progress
}

export const createNumberMixer = (from: number, to: number) => (p: number) =>
    mixNumber(from, to, p)

/**
 * Numbers inside strings are rounded to five decimal places.
 */
export const mixSanitized = (from: number, to: number) => (p: number) =>
    sanitize(mixNumber(from, to, p))
