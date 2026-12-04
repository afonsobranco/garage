# Garage

**Live:** https://afonsobranco.github.io/garage/

A car logbook that lives on your phone. Everything is stored on your device: no accounts, no network calls.

- **Cars:** as many as you like, each with a name, plate, fuel (petrol, diesel, LPG, electric, plug-in hybrid), first registration date and odometer.
- **Fill-ups:** date, odometer, litres (kWh for electric; plug-in hybrids log either), and the price per litre or the total paid (the other is worked out). Inputs accept pt-PT numbers such as `1 234,56` or `45.300 km`.
- **Consumption:** full tank to full tank. Partial fills add up until the next full one, and a fill marked "I missed one before this" breaks the chain, so a forgotten entry never produces a wrong figure. Shows L/100 km (or kWh/100 km) per tank, the average, the last 3 months and €/km.
- **Odometer checks:** a reading lower than an earlier entry (or higher than a later one) is rejected; an unlikely jump asks for confirmation.
- **Costs:** maintenance, repairs, tyres, inspection, tolls, parking, insurance, tax, washing and other. Totals per month and per year, a category breakdown, monthly spend charts and the overall €/km.
- **Maintenance schedule:** oil and filter, air filter, tyres, brakes, timing belt, A/C service and wipers by default (all editable, add your own), each with an interval in km and/or months. Logging a maintenance, repair or tyre cost can mark items as done. Status is OK, soon (within 1 000 km or 30 days) or overdue, and the due date for a km interval is estimated from your average km per day.
- **Portuguese deadlines:** IPO, IUC and insurance renewal on a "coming up" list with "in 12 days" labels (see the rules below).
- **Calendar reminders:** export every deadline and service due date as an `.ics` file with an alert 1 day to 2 weeks before. Re-importing updates events rather than duplicating them (stable UIDs).
- **Backup:** JSON export and import (validated, with a preview and a choice to merge or replace, plus undo) and a CSV of all fill-ups and costs (semicolons and decimal commas for Excel in Portugal).
- Undo for deletes, example data to try it out, light and dark mode (follows the system, with a toggle), installable PWA that works offline, made for phones first.

Data lives in `localStorage` under keys prefixed `garage-` (`garage-data`, `garage-theme`, `garage-ui`), because the origin is shared with the other tools on afonsobranco.github.io.

## Deadline rules

Checked on 4 December 2026.

**IPO (inspeção periódica obrigatória), light passenger cars.** The first inspection is due 4 years after the first registration, then every 2 years until the car is 8, then every year (so at 4, 6, 8, 9, 10… years). It's due by the day and month of the first registration, and can be done in the 3 months before that date without changing the cycle. Garage shows when that window opens. If you enter the date of the last inspection it can also flag one that was missed.
Source: [gov.pt, "Levar o carro à inspeção"](https://www.gov.pt/servicos/levar-o-carro-a-inspecao) (updated 19 October 2026).

**IUC (imposto único de circulação).**
- Up to and including 2026: paid by the end of the month of the registration anniversary. In the year of first registration it's paid within 30 days of the registration deadline (usually by the dealer).
- From 2027, [Decreto-Lei n.º 161/2026, de 4 de agosto](https://diariodarepublica.pt/dr/detalhe/decreto-lei/161-2026-1154275218) changes CIUC article 17: one yearly liquidation per taxpayer covering all their vehicles, with thresholds based on the total.
  - 2027 (transition, art. 6.º): October if the total is 500 € or less; otherwise July and October, or everything in July.
  - From 2028: April if the total is 100 € or less; April and October up to 500 €; April, July and October above that. You can always pay it all in April.
- Garage adds up the yearly IUC amounts you enter on each car (assuming they're all in your name) to pick the right months. Fully electric cars default to exempt.

Sources: [Portal das Finanças, IUC](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Cidadaos/Veiculos/IUC/Paginas/default.aspx) and the [text of Decreto-Lei 161/2026](https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/decreto-lei-161-2026.pdf).

**Insurance:** the renewal date you enter, repeated every year.

These are reminders, not legal advice: check the official sources if a date matters.

## Files

| File | What it does |
|------|--------------|
| `index.html` | Markup and styles |
| `core.js` | Dates, pt-PT number parsing and formatting, consumption, costs, maintenance, IPO/IUC rules, iCalendar, backup and CSV (no DOM) |
| `app.js` | UI and storage |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA |
| `test/core.test.mjs` | Tests for `core.js`: run `node test/core.test.mjs` |

No dependencies and no build step. To run it locally, serve the folder with any static server and open it.
