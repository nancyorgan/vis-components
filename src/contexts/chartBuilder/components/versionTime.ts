/** A data version's time as the version lists show it ("Dec 2, 2026,
 *  9:25 AM"). */
export const formatVersionTime = (ts: number): string =>
	new Date(ts).toLocaleString(undefined, {
		year: "numeric",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})
