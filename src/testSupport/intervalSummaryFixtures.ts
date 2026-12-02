/** Four synthetic, already-summarised data sets (made up for these tests,
 * safe to publish) — the shapes the quick start's interval readings are
 * for — three of them again with rows out of order, and four more where a
 * part of a summary can't be used or no name gives a role (the values find
 * it). The unit tests read them as an upload does;
 * `e2e/autogen-intervals.spec.ts` uploads these same strings as CSV files. */

/** Monthly waits by region: a median with p25 / p75 inside p10 / p90 and
 * a ± margin, region × month (no field picks out one row on its own). */
export const MONTHLY_WAITS_CSV = `month,region,setting,quarter,median_days,p10,p25,p75,p90,margin,visits
2025-01-01,North,Urban,Q1,17.8,11.5,14.8,21.4,25.6,2.0,372
2025-02-01,North,Urban,Q1,20.3,13.5,17.1,24.2,28.8,2.1,425
2025-03-01,North,Urban,Q1,21.9,14.5,18.4,26.1,31.0,2.0,509
2025-04-01,North,Urban,Q2,22.5,14.6,18.8,27.0,32.2,2.0,580
2025-05-01,North,Urban,Q2,23.1,14.7,19.1,27.9,33.5,2.1,634
2025-06-01,North,Urban,Q2,23.3,14.4,19.1,28.4,34.4,2.2,667
2025-07-01,North,Urban,Q3,23.8,14.3,19.3,29.2,35.5,2.1,786
2025-08-01,North,Urban,Q3,23.8,13.8,19.1,29.5,36.1,2.2,797
2025-09-01,North,Urban,Q3,25.2,14.7,20.2,31.2,38.2,2.2,915
2025-10-01,North,Urban,Q4,26.5,15.5,21.2,32.8,40.1,2.3,931
2025-11-01,North,Urban,Q4,28.9,17.3,23.4,35.5,43.2,2.3,963
2025-12-01,North,Urban,Q4,30.9,18.8,25.1,37.8,45.9,2.3,1043
2025-01-01,South,Rural,Q1,25.6,16.1,21.1,31.0,37.3,3.1,369
2025-02-01,South,Rural,Q1,27.5,17.5,22.8,33.2,39.9,2.8,485
2025-03-01,South,Rural,Q1,28.7,18.2,23.7,34.7,41.7,2.9,526
2025-04-01,South,Rural,Q2,30.0,19.0,24.8,36.3,43.6,2.9,569
2025-05-01,South,Rural,Q2,30.1,18.6,24.6,36.7,44.4,2.9,605
2025-06-01,South,Rural,Q2,29.3,17.2,23.6,36.2,44.2,2.9,676
2025-07-01,South,Rural,Q3,29.7,17.1,23.7,36.9,45.3,2.9,754
2025-08-01,South,Rural,Q3,29.2,16.1,22.9,36.7,45.5,2.9,826
2025-09-01,South,Rural,Q3,29.7,16.0,23.2,37.5,46.6,2.9,863
2025-10-01,South,Rural,Q4,31.1,16.9,24.4,39.2,48.7,2.9,955
2025-11-01,South,Rural,Q4,32.0,17.3,25.0,40.4,50.2,2.9,1005
2025-12-01,South,Rural,Q4,34.1,18.9,26.9,42.8,53.0,2.9,1090
2025-01-01,East,Urban,Q1,14.3,8.0,11.3,17.9,22.1,2.0,383
2025-02-01,East,Urban,Q1,16.5,9.7,13.2,20.4,25.0,2.1,429
2025-03-01,East,Urban,Q1,17.4,10.0,13.9,21.6,26.5,2.0,540
2025-04-01,East,Urban,Q2,18.0,10.1,14.2,22.5,27.8,2.0,579
2025-05-01,East,Urban,Q2,18.3,9.9,14.3,23.1,28.7,2.1,653
2025-06-01,East,Urban,Q2,19.2,10.3,14.9,24.3,30.2,2.1,705
2025-07-01,East,Urban,Q3,19.2,9.7,14.7,24.6,30.9,2.2,745
2025-08-01,East,Urban,Q3,19.0,9.0,14.2,24.7,31.4,2.2,827
2025-09-01,East,Urban,Q3,19.5,9.0,14.5,25.5,32.5,2.2,876
2025-10-01,East,Urban,Q4,21.0,10.0,15.8,27.3,34.6,2.2,975
2025-11-01,East,Urban,Q4,22.3,10.8,16.8,28.9,36.6,2.3,1013
2025-12-01,East,Urban,Q4,23.7,11.6,17.9,30.6,38.6,2.3,1076
2025-01-01,West,Rural,Q1,31.2,21.8,26.7,36.6,42.9,2.8,439
2025-02-01,West,Rural,Q1,32.8,22.8,28.0,38.5,45.1,3.0,442
2025-03-01,West,Rural,Q1,33.3,22.8,28.3,39.3,46.3,2.8,533
2025-04-01,West,Rural,Q2,33.4,22.4,28.1,39.7,47.0,2.9,576
2025-05-01,West,Rural,Q2,33.5,21.9,28.0,40.1,47.8,2.9,609
2025-06-01,West,Rural,Q2,32.8,20.7,27.0,39.7,47.8,2.8,721
2025-07-01,West,Rural,Q3,32.3,19.7,26.3,39.5,47.9,2.9,739
2025-08-01,West,Rural,Q3,32.2,19.1,26.0,39.7,48.5,2.8,849
2025-09-01,West,Rural,Q3,31.9,18.2,25.4,39.7,48.8,2.9,875
2025-10-01,West,Rural,Q4,33.2,19.0,26.5,41.3,50.8,2.8,970
2025-11-01,West,Rural,Q4,34.7,20.0,27.7,43.1,52.9,2.9,1029
2025-12-01,West,Rural,Q4,35.5,20.3,28.2,44.2,54.4,2.9,1053
`

/** One row per service line: a five-number summary, a mean with a CI
 * (one blank upper end) and a ± margin, two years of waits, a low / high
 * rate range whose rate column falls outside it, and plain measures. */
export const SERVICE_LINES_CSV = `service_line,division,priority,los_min,los_q1,los_median,los_q3,los_max,los_mean,ci_low,ci_high,margin,wait_2019,wait_2024,rate_low,rate_high,readmit_rate,discharges
Cardiology,Medical,High,2,3,6,8,12,6.5,5.1,8.1,1.4,21,17,19,29,11.6,320
Orthopedics,Surgical,Medium,1,2,4,8,15,5.0,3.7,6.5,1.3,18,29,20,26,13.6,540
Oncology,Medical,High,2,4,7,11,15,7.8,6.5,9.3,1.3,15,13,13,24,13.4,760
Neurology,Medical,Medium,1,2,4,6,10,4.9,4.3,,0.6,17,20,21,26,9.7,1200
General surgery,Surgical,High,1,3,6,8,15,7.4,6.7,8.2,0.7,25,30,13,21,17.5,1200
Dermatology,Outpatient,Low,2,4,7,11,15,7.5,6.7,8.4,0.8,33,27,16,36,17.3,2100
Psychiatry,Outpatient,Medium,1,3,4,6,13,4.5,4.1,5.0,0.4,14,29,20,34,18.8,1200
Pediatrics,Medical,Low,1,2,4,7,14,5.1,4.4,5.9,0.7,21,21,20,35,15.4,1200
`

/** Daily open / high / low / close with an up / down column. */
export const DAILY_PRICES_CSV = `date,open,high,low,close,direction,volume,week
2026-03-02,42.0,43.46,41.12,42.55,up,126835,Week 1
2026-03-03,42.55,43.11,40.87,41.79,down,127980,Week 1
2026-03-04,41.79,42.77,40.7,41.91,up,269627,Week 1
2026-03-05,41.91,42.33,41.17,41.96,up,162627,Week 1
2026-03-06,41.96,44.04,41.45,43.19,up,313883,Week 1
2026-03-09,43.19,43.48,41.25,41.87,down,161056,Week 2
2026-03-10,41.87,43.05,41.12,41.96,up,80457,Week 2
2026-03-11,41.96,44.05,41.18,43.54,up,280315,Week 2
2026-03-12,43.54,44.09,41.52,42.36,down,127836,Week 2
2026-03-13,42.36,44.46,41.59,43.87,up,100819,Week 2
2026-03-16,43.87,46.43,43.25,45.58,up,258404,Week 3
2026-03-17,45.58,45.92,43.19,44.28,down,86611,Week 3
2026-03-18,44.28,45.37,43.49,44.75,up,226777,Week 3
2026-03-19,44.75,45.87,43.71,45.24,up,117418,Week 3
2026-03-20,45.24,45.78,44.32,45.56,up,254328,Week 3
2026-03-23,45.56,46.43,43.99,44.32,down,316771,Week 4
2026-03-24,44.32,45.31,43.17,43.4,down,131067,Week 4
2026-03-25,43.4,44.44,42.91,43.55,up,210644,Week 4
2026-03-26,43.55,45.12,42.68,44.87,up,295448,Week 4
2026-03-27,44.87,46.52,44.2,45.59,up,278513,Week 4
`

/** One row per year: a median with p25 / p75 inside p10 / p90, actual
 * then projected. */
export const YEARLY_PROJECTION_CSV = `year,p25,median,p75,p10,p90,status
2019,713009,746607,783564,679412,823880,Actual
2020,613188,642082,673865,584294,708537,Actual
2021,686770,719131,754727,654409,793561,Actual
2022,817256,855766,898126,778747,944337,Actual
2023,832187,871401,914535,792974,961591,Actual
2024,847828,887779,931724,807878,979664,Actual
2025,871367,912427,957592,830308,1006863,Actual
2026,892099,946023,1005338,838176,1070046,Projected
2027,911056,978578,1052852,843534,1133878,Projected
2028,926485,1008145,1097970,844825,1195962,Projected
2029,945843,1042826,1149507,848860,1265886,Projected
2030,950824,1062374,1185078,839275,1318937,Projected
2031,955466,1082069,1221331,828864,1373253,Projected
`

// Copies with rows that break the order their names promise — data errors
// the chart draws as it is (names are enough: the same buttons light up and
// place the same pairs as on the clean files).

/** SERVICE_LINES_CSV, but: Cardiology's CI turned round (ci_low above
 * ci_high), Orthopedics' q1 above its q3, Oncology's median above its q3,
 * General surgery's mean above its CI, Dermatology's rate_low above its
 * rate_high, Psychiatry's max below its q3. */
export const SERVICE_LINES_OUT_OF_ORDER_CSV = `service_line,division,priority,los_min,los_q1,los_median,los_q3,los_max,los_mean,ci_low,ci_high,margin,wait_2019,wait_2024,rate_low,rate_high,readmit_rate,discharges
Cardiology,Medical,High,2,3,6,8,12,6.5,8.1,5.1,1.4,21,17,19,29,11.6,320
Orthopedics,Surgical,Medium,1,8,4,2,15,5.0,3.7,6.5,1.3,18,29,20,26,13.6,540
Oncology,Medical,High,2,4,12,11,15,7.8,6.5,9.3,1.3,15,13,13,24,13.4,760
Neurology,Medical,Medium,1,2,4,6,10,4.9,4.3,,0.6,17,20,21,26,9.7,1200
General surgery,Surgical,High,1,3,6,8,15,9.0,6.7,8.2,0.7,25,30,13,21,17.5,1200
Dermatology,Outpatient,Low,2,4,7,11,15,7.5,6.7,8.4,0.8,33,27,36,16,17.3,2100
Psychiatry,Outpatient,Medium,1,3,4,6,5,4.5,4.1,5.0,0.4,14,29,20,34,18.8,1200
Pediatrics,Medical,Low,1,2,4,7,14,5.1,4.4,5.9,0.7,21,21,20,35,15.4,1200
`

/** DAILY_PRICES_CSV, but: 03-04 closes above its high, 03-10 opens below
 * its low, 03-12 has its low and high turned round. */
export const DAILY_PRICES_OUT_OF_ORDER_CSV = `date,open,high,low,close,direction,volume,week
2026-03-02,42.0,43.46,41.12,42.55,up,126835,Week 1
2026-03-03,42.55,43.11,40.87,41.79,down,127980,Week 1
2026-03-04,41.79,42.77,40.7,43.5,up,269627,Week 1
2026-03-05,41.91,42.33,41.17,41.96,up,162627,Week 1
2026-03-06,41.96,44.04,41.45,43.19,up,313883,Week 1
2026-03-09,43.19,43.48,41.25,41.87,down,161056,Week 2
2026-03-10,40.5,43.05,41.12,41.96,up,80457,Week 2
2026-03-11,41.96,44.05,41.18,43.54,up,280315,Week 2
2026-03-12,43.54,41.52,44.09,42.36,down,127836,Week 2
2026-03-13,42.36,44.46,41.59,43.87,up,100819,Week 2
2026-03-16,43.87,46.43,43.25,45.58,up,258404,Week 3
2026-03-17,45.58,45.92,43.19,44.28,down,86611,Week 3
2026-03-18,44.28,45.37,43.49,44.75,up,226777,Week 3
2026-03-19,44.75,45.87,43.71,45.24,up,117418,Week 3
2026-03-20,45.24,45.78,44.32,45.56,up,254328,Week 3
2026-03-23,45.56,46.43,43.99,44.32,down,316771,Week 4
2026-03-24,44.32,45.31,43.17,43.4,down,131067,Week 4
2026-03-25,43.4,44.44,42.91,43.55,up,210644,Week 4
2026-03-26,43.55,45.12,42.68,44.87,up,295448,Week 4
2026-03-27,44.87,46.52,44.2,45.59,up,278513,Week 4
`

/** YEARLY_PROJECTION_CSV, but: 2024's p25 and p75 turned round, 2027's
 * p10 above its p25, 2029's median above its p75. */
export const YEARLY_PROJECTION_OUT_OF_ORDER_CSV = `year,p25,median,p75,p10,p90,status
2019,713009,746607,783564,679412,823880,Actual
2020,613188,642082,673865,584294,708537,Actual
2021,686770,719131,754727,654409,793561,Actual
2022,817256,855766,898126,778747,944337,Actual
2023,832187,871401,914535,792974,961591,Actual
2024,931724,887779,847828,807878,979664,Actual
2025,871367,912427,957592,830308,1006863,Actual
2026,892099,946023,1005338,838176,1070046,Projected
2027,911056,978578,1052852,960000,1133878,Projected
2028,926485,1008145,1097970,844825,1195962,Projected
2029,945843,1200000,1149507,848860,1265886,Projected
2030,950824,1062374,1185078,839275,1318937,Projected
2031,955466,1082069,1221331,828864,1373253,Projected
`

// A part of a summary that can't be used leaves the rest offered.

/** Daily prices whose close is posted on two days only: too few rows hold
 * all four, so there is no candlestick — and low → high is still a plain
 * range (Range bars). */
export const DAILY_PRICES_CLOSE_PENDING_CSV = `date,open,high,low,close,volume
2026-03-02,42.0,43.46,41.12,,126835
2026-03-03,42.55,43.11,40.87,,127980
2026-03-04,41.79,42.77,40.7,,269627
2026-03-05,41.91,42.33,41.17,,162627
2026-03-06,41.96,44.04,41.45,43.19,313883
2026-03-09,43.19,43.48,41.25,41.87,161056
`

/** One row per site, two point estimates equally good (forecast and
 * fitted, both inside the limits on every row): neither is the center, so
 * lower → upper is a range without one (Range bars, a dumbbell). */
export const SITE_FORECASTS_TWO_CENTERS_CSV = `site,region,forecast,fitted,lower,upper
Ashford,East,52.1,51.8,47.3,56.9
Bexley,East,48.6,48.9,44.0,53.2
Camden,West,61.3,60.7,55.8,66.8
Dalston,West,57.4,57.9,52.6,62.2
Enfield,North,45.2,45.0,40.9,49.5
`

// Names no rule knows (Spanish): the values alone find the summary.

/** One row per service line: an estimate between its two bands on every
 * row (Error bars), and a count of discharges far from their scale. */
export const SERVICE_LINES_UNNAMED_CSV = `servicio,division,banda_inf,estimacion,banda_sup,altas
Cardiologia,Medica,5.1,6.5,8.1,320
Ortopedia,Quirurgica,3.7,5.0,6.5,540
Oncologia,Medica,6.5,7.8,9.3,760
Neurologia,Medica,4.3,4.9,5.6,1200
Cirugia general,Quirurgica,6.7,7.4,8.2,1200
Dermatologia,Ambulatoria,6.7,7.5,8.4,2100
Psiquiatria,Ambulatoria,4.1,4.5,5.0,1200
Pediatria,Medica,4.4,5.1,5.9,1200
`

/** DAILY_PRICES_CSV with Spanish names: the high and low bracket the two
 * that cross on every row (open / high / low / close, Candlestick), and the
 * up / down column says which. */
export const DAILY_PRICES_UNNAMED_CSV = `fecha,apertura,maximo,minimo,cierre,sentido,volumen
2026-03-02,42.0,43.46,41.12,42.55,sube,126835
2026-03-03,42.55,43.11,40.87,41.79,baja,127980
2026-03-04,41.79,42.77,40.7,41.91,sube,269627
2026-03-05,41.91,42.33,41.17,41.96,sube,162627
2026-03-06,41.96,44.04,41.45,43.19,sube,313883
2026-03-09,43.19,43.48,41.25,41.87,baja,161056
2026-03-10,41.87,43.05,41.12,41.96,sube,80457
2026-03-11,41.96,44.05,41.18,43.54,sube,280315
2026-03-12,43.54,44.09,41.52,42.36,baja,127836
2026-03-13,42.36,44.46,41.59,43.87,sube,100819
2026-03-16,43.87,46.43,43.25,45.58,sube,258404
2026-03-17,45.58,45.92,43.19,44.28,baja,86611
2026-03-18,44.28,45.37,43.49,44.75,sube,226777
2026-03-19,44.75,45.87,43.71,45.24,sube,117418
2026-03-20,45.24,45.78,44.32,45.56,sube,254328
2026-03-23,45.56,46.43,43.99,44.32,baja,316771
2026-03-24,44.32,45.31,43.17,43.4,baja,131067
2026-03-25,43.4,44.44,42.91,43.55,sube,210644
2026-03-26,43.55,45.12,42.68,44.87,sube,295448
2026-03-27,44.87,46.52,44.2,45.59,sube,278513
`
