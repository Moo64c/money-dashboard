// What a holding is: its sector and whether it is a stock or a fund. Investment reports do not say, so this knows the
// tickers people hold most; anything else is "Not sorted" until you choose. Nothing is looked up online.
export const SECTORS = {
  tech: 'Technology', comm: 'Communication & media', consumer: 'Shopping, cars & travel', staples: 'Food & household', health: 'Health', finance: 'Finance', industry: 'Industry & defence',
  energy: 'Energy', materials: 'Materials', utilities: 'Utilities', property: 'Real estate', broad: 'Broad market funds', bonds: 'Bonds', gold: 'Gold & commodities', crypto: 'Crypto',
};
const words = text => text.trim().split(/\s+/);
const STOCKS = Object.entries({
  tech: 'AAPL MSFT NVDA AVGO ORCL CRM ADBE AMD INTC QCOM TXN CSCO IBM INTU NOW AMAT LRCX KLAC MU ADI MRVL NXPI ON MCHP ASML TSM ARM SAP SHOP PANW CRWD FTNT ZS NET DDOG SNOW MDB PLTR TEAM WDAY ADSK SNPS CDNS ANET DELL HPQ HPE SMCI STX WDC NTAP ACN CTSH INFY GLW APH TEL KEYS UBER DOCU OKTA TWLO PATH GTLB U UI AI SOUN IONQ RGTI CHKP CYBR NICE WIX MNDY GLBE TSEM NVMI CAMT S FROG VRNS CEVA RDWR SEDG',
  comm: 'GOOGL GOOG META NFLX DIS CMCSA T VZ TMUS CHTR WBD PARA SPOT EA TTWO RBLX PINS SNAP RDDT MTCH ROKU NYT FOX FOXA OMC IPG BIDU NTES',
  consumer: 'AMZN TSLA HD LOW MCD SBUX NKE BKNG ABNB EXPE TJX ROST LULU CMG YUM TGT F GM RIVN LCID NIO XPEV LI RACE TM HMC BABA JD PDD MELI EBAY ETSY W CHWY BBY ULTA MAR HLT RCL CCL NCLH LVS MGM WYNN DKNG ORLY AZO GME DHI LEN CVNA SE',
  staples: 'WMT COST PG KO PEP PM MO MDLZ CL KMB GIS K KHC HSY STZ KR SYY EL MNST KDP DEO UL BUD BTI ADM TSN CAG CPB CLX CHD DG DLTR',
  health: 'LLY JNJ UNH ABBV MRK PFE TMO ABT DHR AMGN ISRG GILD VRTX REGN BMY CVS CI ELV HUM MDT SYK BSX BDX ZTS MRNA BNTX NVO AZN NVS GSK SNY TEVA BIIB ILMN DXCM IDXX HCA MCK VTRS HIMS',
  finance: 'JPM BAC WFC C GS MS BLK SCHW AXP V MA PYPL XYZ SQ COF USB PNC TFC BX KKR APO SPGI MCO ICE CME CB PGR AIG MET PRU ALL TRV AFL MMC AON BRK BRK.B BRK.A BRKB BRKA HOOD SOFI AFRM NU UPST LMND ALLY HSBC TD RY BNS UBS ING MAIN ARCC',
  industry: 'CAT DE BA GE GEV HON UPS FDX UNP CSX NSC LMT RTX NOC GD MMM EMR ETN ITW PH ROK WM RSG CARR OTIS CMI PCAR DAL UAL AAL LUV ADP PAYX ESLT RKLB KTOS AXON TDG LHX VRT ZIM',
  energy: 'XOM CVX COP EOG SLB OXY PSX MPC VLO KMI WMB OKE ET EPD DVN HES HAL BKR SHEL BP TTE ENB TRP EQNR PBR FANG LNG CCJ',
  materials: 'LIN APD SHW ECL FCX NEM GOLD B AEM NUE DOW DD ALB BHP RIO VALE CF MOS ICL WPM FNV SCCO PPG',
  utilities: 'NEE DUK SO D AEP EXC SRE XEL ED PEG WEC VST CEG NRG ORA AWK PCG ENLT',
  property: 'PLD AMT CCI EQIX O SPG PSA WELL DLR VICI AVB EQR STAG WPC NNN MPW ADC IRM SBAC VTR ARE EPR LTC NLY AGNC STWD',
  crypto: 'COIN MSTR MARA RIOT CLSK HUT CRCL',
}).flatMap(([sector, list]) => words(list).map(t => [t, { sector, type: 'stock' }]));
const FUNDS = Object.entries({
  broad: 'SPY VOO IVV SPLG SPYM VTI ITOT SCHB VT ACWI VXUS VEA VWO IEFA IEMG EFA EEM QQQ QQQM DIA IWM IWB IWF IWD VUG VTV VB VO VIG VYM SCHD SCHG SCHX SCHV DGRO HDV DVY NOBL SPYD SDY JEPI JEPQ DIVO QYLD XYLD COWZ AVUV RSP MOAT MTUM QUAL USMV VGK EWJ INDA MCHI FXI KWEB EIS CSPX VUAA VWCE VWRA EIMI IWDA ARKK VOOG VOOV SPHD DGRW TQQQ SQQQ UPRO SSO',
  bonds: 'BND AGG TLT IEF SHY SGOV BIL SHV TIP LQD HYG JNK VCIT VCSH BSV BNDX MUB GOVT USFR TFLO SPTL EDV JAAA BINC PFF EMB', gold: 'GLD IAU GLDM SLV GDX GDXJ DBC PDBC USO SGOL', crypto: 'IBIT FBTC GBTC ETHA BITO ETHE ARKB BITB',
  tech: 'XLK VGT SMH SOXX SOXL IGV CIBR HACK BOTZ AIQ FTEC IYW SKYY', comm: 'XLC VOX', consumer: 'XLY VCR', staples: 'XLP VDC', health: 'XLV VHT IBB XBI IHI', finance: 'XLF VFH KRE KBE', industry: 'XLI VIS ITA PAVE XAR JETS', energy: 'XLE VDE URA URNM ICLN TAN AMLP', materials: 'XLB VAW LIT COPX REMX', utilities: 'XLU VPU', property: 'VNQ XLRE SCHH VNQI IYR REET',
}).flatMap(([sector, list]) => words(list).map(t => [t, { sector, type: 'fund' }]));
const KNOWN = new Map([...STOCKS, ...FUNDS]);
// For a report that gives the company's name and no ticker.
const NAMES = Object.entries({
  apple: 'AAPL', microsoft: 'MSFT', nvidia: 'NVDA', alphabet: 'GOOGL', google: 'GOOGL', amazon: 'AMZN', 'meta platforms': 'META', facebook: 'META', tesla: 'TSLA', broadcom: 'AVGO', berkshire: 'BRK', 'jpmorgan': 'JPM', 'jp morgan': 'JPM', visa: 'V', mastercard: 'MA', walmart: 'WMT', costco: 'COST', 'coca cola': 'KO', 'coca-cola': 'KO', pepsico: 'PEP', 'procter': 'PG', johnson: 'JNJ',
  netflix: 'NFLX', disney: 'DIS', 'walt disney': 'DIS', 'home depot': 'HD', mcdonald: 'MCD', starbucks: 'SBUX', nike: 'NKE', 'eli lilly': 'LLY', pfizer: 'PFE', abbvie: 'ABBV', merck: 'MRK', exxon: 'XOM', chevron: 'CVX', 'realty income': 'O', oracle: 'ORCL', adobe: 'ADBE', salesforce: 'CRM', intel: 'INTC', qualcomm: 'QCOM', palantir: 'PLTR', cisco: 'CSCO', boeing: 'BA', caterpillar: 'CAT', altria: 'MO', verizon: 'VZ', unitedhealth: 'UNH', paypal: 'PYPL', coinbase: 'COIN', 'teva': 'TEVA', 'taiwan semi': 'TSM', asml: 'ASML', 'micron': 'MU', alibaba: 'BABA',
});

/** The tickers a name may stand for: what is in brackets, or all of a short name. "US" only says where it trades. */
export function tickers(name) {
  const inside = /\(([^)]*)\)?\s*$/.exec(name)?.[1] ?? '', outside = name.replace(/\([^)]*\)?\s*$/, '');
  const tokens = text => text.split(/[\s/:]+/).map(t => t.replace(/[^A-Za-z.]/g, '')).filter(t => t && !/^US$/i.test(t));
  const whole = tokens(outside);
  return [...tokens(inside), ...(whole.length === 1 && /^[A-Z.]{1,5}$/.test(whole[0]) ? whole : [])].map(t => t.toUpperCase());
}

const namedLike = name => { const low = name.toLowerCase().trim(); return NAMES.find(([n]) => low.startsWith(n))?.[1]; };
const NOT_TICKERS = new Set(['ACC', 'DIST', 'ETF', 'INC', 'LTD', 'CORP', 'PLC', 'REIT', 'ADR', 'CL', 'CO', 'NV', 'SA', 'AG', 'THE', 'USD', 'ILS', 'EUR', 'IL']);
/** The most likely ticker of a holding: one known here, then by the company's name, then whatever stands where a ticker would. */
export function tickerOf(name) {
  const all = tickers(name).filter(t => !NOT_TICKERS.has(t));
  return all.find(t => KNOWN.has(t)) ?? namedLike(name) ?? all.find(t => /^[A-Z.]{1,5}$/.test(t)) ?? null;
}

/** {sector, type}: sector from SECTORS or null, type 'stock', 'fund' or null. chosen is the sector you picked, symbol the ticker you typed. */
export function aboutOf(name, chosen, symbol) {
  const byName = namedLike(name);
  const found = KNOWN.get(symbol?.replace('-', '.')) ?? tickers(name).map(t => KNOWN.get(t)).find(Boolean) ?? (byName ? KNOWN.get(byName) : null) ?? (/\b(etf|ishares|vanguard|spdr|invesco)\b/i.test(name) ? { sector: null, type: 'fund' } : { sector: null, type: null });
  return SECTORS[chosen] ? { sector: chosen, type: found.type ?? (['broad', 'bonds'].includes(chosen) ? 'fund' : 'stock') } : found;
}
