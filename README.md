# Stockr (web app)

Open it to see which NSE shares have strong buying and a rising trend, then which of those
companies pass basic health checks. It is only HTML, CSS and JavaScript: no server, no build
step and no libraries to install. It reads market data and **never places orders**. The lists
are a starting point for your own research, not investment advice.

## Run it on this Mac

    cd ~/Desktop/Stockr
    npm start

Open http://localhost:8080 and paste your Upstox **Analytics token** (free and read-only, from
https://account.upstox.com/developer/apps#analytics), or tap **Try with sample data**.
Opening `index.html` by double-clicking does not work; browsers block it.

## Put it on your phone

1. Put this project in a GitHub repository, with `index.html` at the top level. Never add your
   Upstox token to any file here: the app asks for it and keeps it in your browser.
2. In the repository, open Settings > Pages and publish the `main` branch, `/ (root)` folder.
3. Open the address on your phone, then use Share > Add to Home Screen (iPhone) or
   menu > Add to Home screen (Android).
4. Open it **from the new icon** and paste the token there. iPhone keeps home screen apps
   separate from Safari, so a token pasted in Safari is not carried over.

## How stocks are chosen

1. **Stocks:** ordinary company shares from Rs 50 to 300, the 100 with the highest traded value
   today. ETFs, SME and restricted series are left out.
2. **Buying:** 60% of the figure is volume over the last 30 minutes, 40% is pending orders right now.
   The exchange does not publish buying volume, so it is estimated: a candle closing near its high
   counts as mostly buying. Without pending orders, volume is used alone. The limit is 60% of
   buying plus selling.
3. **Trend:** a score from -100 to +100 from VWAP, EMA 9/21, the last 30 minutes, the first
   15 minutes' range, RSI, candle patterns and volume. +40 is rising, -40 is falling. These
   weights are a reasonable starting point and **have not been backtested**.
4. **Lists:** Buy side needs strong buying and a rising trend. Sell side needs strong selling and a
   falling trend. Everything else is Neutral.
5. **Radar:** Buy side stocks that pass all three checks. Missing data never counts as a pass.
   - Sales and profit: profitable in each of the last three quarters, and latest sales no more than
     5% below the average of the previous two.
   - Promoters: holding has not dropped by more than 1 percentage point in six months.
   - FII and DII: combined holding has not fallen in six months.

Prices, stock count, the buying limit and automatic refresh can be changed in Settings.

## Limits

- It only works while open. It cannot record in the background or send alerts.
- Company market cap is a rough estimate (P/E times the last four quarters' profit).
- Order book figures are typed in by you from company filings. They are not used for Radar.
- Monthly sales are not available from Upstox.
- The token is saved in the browser. Do not use a shared device, and do not host other people's
  code under the same `yourname.github.io` address.

## Keep the company list current

New listings and share splits change the list, so refresh it about once a month and upload the
changed `data/companies.json`:

    npm run update-stocks

Run the tests with `npm test` (Node.js 22 or newer).
