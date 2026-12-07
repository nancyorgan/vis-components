/** Which ticks of a continuous axis carry a label under "Label every N
 * ticks" (`AxisConfig.tickLabelEvery`). Every tick still draws its mark;
 * only the labels thin out.
 *
 * `values` are the axis's tick values in axis order. `every` of 1 (or
 * absent) labels them all. Otherwise:
 *
 * - Evenly spaced numbers count from ZERO, so the labels land on the round
 *   values: ticks 5 apart labelled every 2nd read 0, 10, 20 whether the
 *   axis starts at 0, 5 or -15.
 * - Anything else (dates, custom breaks among the automatic ticks, too few
 *   ticks to hold a multiple) counts from the FIRST tick. */
export const labelledTickFlags = (
	values: readonly unknown[],
	every: number | null | undefined
): boolean[] => {
	const n = Math.max(1, Math.floor(every ?? 1))
	if (n <= 1 || !Number.isFinite(n)) return values.map(() => true)
	const fromFirst = values.map((_, i) => i % n === 0)
	if (values.length < 2 || !values.every((v) => typeof v === "number")) {
		return fromFirst
	}
	const nums = values as readonly number[]
	const step = nums[1] - nums[0]
	if (!(step > 0)) return fromFirst
	const even = nums.every(
		(v, i) => i === 0 || Math.abs(v - nums[i - 1] - step) <= step * 1e-6
	)
	if (!even) return fromFirst
	const fromZero = nums.map((v) => {
		const k = Math.round(v / step)
		return ((k % n) + n) % n === 0
	})
	return fromZero.some(Boolean) ? fromZero : fromFirst
}
