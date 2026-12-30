// Ordinary company shares only: leaves out ETFs, SME and restricted series.
export function pickCompanies(instruments) {
  return instruments
    .filter((x) => x.segment === 'NSE_EQ' && x.instrument_type === 'EQ' && x.security_type === 'NORMAL'
      && /^INE/.test(x.isin ?? '') && x.instrument_key === `NSE_EQ|${x.isin}`)
    .map((x) => [x.trading_symbol, x.isin, x.name])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
