/** Fast, stable non-crypto string hash (FNV-1a, 32-bit) rendered hex: a
 *  cheap bucket key or a stable id. Never proof of equality — confirm that
 *  separately where it matters. */
export const fnv1a = (s: string): string => {
	let h = 0x811c9dc5
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i)
		h = Math.imul(h, 0x01000193)
	}
	return (h >>> 0).toString(16)
}
