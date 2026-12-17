# Sample sources

Each sample is a pile of real public documents, nearly all from November and December 2026, joined into one PDF. None of them is in PageCleave's training, dev or test data: every URL, sha256 and document ID was checked against `release_data/manifest.jsonl`, `fresh_data/manifest.jsonl`, `eu_data/manifest.jsonl`, `asian_data/manifest.jsonl`, `dutch_data/manifest.jsonl`, `dutch_data/candidates.jsonl` (`tools/build_samples.py`, `check_fresh`).

## us-federal.pdf

| Pages | Document | Source | sha256 |
|---|---|---|---|
| 1-2 | IRS Form SS-4, Application for Employer Identification Number (Rev. December 2026) | https://www.irs.gov/pub/irs-pdf/fss4.pdf | `99ab6c63f717b1b9` |
| 3-6 | H.R. 7298, 119th Congress, introduced January 30, 2026 | https://www.govinfo.gov/content/pkg/BILLS-119hr7298ih/pdf/BILLS-119hr7298ih.pdf | `aca117492e9eb3d8` |
| 7-16 | HUD notice: Section 8 Housing Assistance Payments Program, Annual Adjustment Factors, Fiscal Year 2027 (FR Doc. 2026-25534) | https://public-inspection.federalregister.gov/2026-25534.pdf | `46dd0fc473677032` |
| 17-24 | Federal Circuit opinion, University of Massachusetts v. Forte Biosciences, No. 2025-1342, December 14, 2026 | https://www.cafc.uscourts.gov/opinions-orders/25-1342.OPINION.12-14-2026_2799938.pdf | `139de4e1a530465d` |
| 25-25 | IRS Form 9465, Payment Plan Request (Rev. December 2026) | https://www.irs.gov/pub/irs-pdf/f9465.pdf | `2c1253f4902d2ae2` |
| 26-28 | U.S. Commission on Civil Rights: Notice of Public Meeting of the Wisconsin Advisory Committee (FR Doc. 2026-25614) | https://public-inspection.federalregister.gov/2026-25614.pdf | `d4838699e2092f9b` |
| 29-30 | H.R. 7642, 119th Congress, introduced February 23, 2026 | https://www.govinfo.gov/content/pkg/BILLS-119hr7642ih/pdf/BILLS-119hr7642ih.pdf | `0a248259c22beff1` |
| 31-34 | SEC order approving the PCAOB budget and annual accounting support fee for 2027 (FR Doc. 2026-25599) | https://public-inspection.federalregister.gov/2026-25599.pdf | `7118c29b6b4b44a7` |
| 35-35 | Federal Circuit order, BTL Industries v. InMode, No. 2026-1223, December 15, 2026 | https://www.cafc.uscourts.gov/opinions-orders/26-1223.ORDER.12-15-2026_2800763.pdf | `3ca96bcc00d0967a` |
| 36-37 | IRS Form 56, Notice Concerning Fiduciary Relationship (Rev. June 2026) | https://www.irs.gov/pub/irs-pdf/f56.pdf | `ef82ec5a7dc8c113` |

## de-eu-scanned.pdf

| Pages | Document | Source | sha256 |
|---|---|---|---|
| 1-1 | Europäischer Rechnungshof, Sonderbericht 26/2026 (Bekanntmachung), CELEX 52026SA0026(01) | http://publications.europa.eu/resource/cellar/88f40028-e227-11f1-aefc-01aa75ed71a1.0004.01/DOC_1 | `247e22a752d6fcf0` |
| 2-6 | COM(2026) 642, Vorschlag für einen Durchführungsbeschluss des Rates (Ukraine-Fazilität, zehnte Tranche), CELEX 52026PC0642 | http://publications.europa.eu/resource/cellar/a74679f2-e4c5-11f1-b745-01aa75ed71a1.0008.02/DOC_1 | `72beeb326556c2de` |
| 7-7 | Euro-Wechselkurs, 20. November 2026 (C/2026/5576) | http://publications.europa.eu/resource/cellar/88529ef4-e6de-11f1-b745-01aa75ed71a1.0004.01/DOC_1 | `b710b4ae231e3abb` |
| 8-19 | Urteil des Gerichtshofs (Vierte Kammer) vom 19. November 2026, LK gegen Firmenauskunft P.U.R. GmbH, CELEX 62025CJ0528 | http://publications.europa.eu/resource/cellar/3ebc8812-e3fd-11f1-b745-01aa75ed71a1.0001.04/DOC_1 | `a30493c320363c54` |
| 20-22 | Durchführungsverordnung (EU) 2026/2640 der Kommission vom 23. November 2026 zum Verbot der Fischerei auf Sandrochen, CELEX 32026R2640 | http://publications.europa.eu/resource/cellar/e56c31d5-ec5e-11f1-b745-01aa75ed71a1.0004.01/DOC_1 | `82c7f1fe13b38fb6` |
| 23-24 | Beschluss (EU) 2026/2679 des Rates vom 30. November 2026 (Ausschuss der Regionen, Niederlande), CELEX 32026D2679 | http://publications.europa.eu/resource/cellar/63c27b62-ef83-11f1-a9c0-01aa75ed71a1.0004.01/DOC_1 | `1c8490c762721ce1` |
| 25-32 | Verbindliche Ursprungsauskunft, Liste der benannten Zollbehörden (C/2026/6511), CELEX 52026XC06511 | http://publications.europa.eu/resource/cellar/b815f68e-f503-11f1-a9c0-01aa75ed71a1.0004.01/DOC_1 | `2fce519214e4ee4a` |
| 33-34 | Beschluss (EU) 2026/2638 der Europäischen Zentralbank vom 19. November 2026 (EZB/2026/30), CELEX 32026D2638 | http://publications.europa.eu/resource/cellar/083ee37b-e93a-11f1-b745-01aa75ed71a1.0004.01/DOC_1 | `945fb4225990da21` |
| 35-35 | Durchführungsverordnung (EU) 2026/2630 der Kommission vom 22. November 2026 zur Eintragung der geografischen Angabe „Salam Poiana Mărului“ (g.g.A.), CELEX 32026R2630 | http://publications.europa.eu/resource/cellar/ea4be7e8-ec5e-11f1-b745-01aa75ed71a1.0004.01/DOC_1 | `7931f8920155f68c` |

## nl-government.pdf

| Pages | Document | Source | sha256 |
|---|---|---|---|
| 1-10 | Kamerbrief Gezonde academische cultuur, ministerie van Onderwijs, Cultuur en Wetenschap, 16 december 2026 | https://open.overheid.nl/documenten/4482ae1d-5862-46b1-9916-ec1533da2e10/pdf | `908be86aec945fea` |
| 11-15 | Gemeenteblad 2026, 555518: Verordening lijkbezorgingsrechten 2027, gemeente Reimerswaal | https://zoek.officielebekendmakingen.nl/gmb-2026-555518.pdf | `e285a3013d36f97e` |
| 16-17 | Kamerbrief Aanbieding Jaarplan 2027 Douane, ministerie van Financiën, 16 december 2026 | https://open.overheid.nl/documenten/662b105f-5d2e-44f4-bc2e-1de64b9fc539/pdf | `9bbc4391ad950690` |
| 18-23 | Aanhangsel van de Handelingen 2026-2027, 706: antwoord op Kamervragen over smart-tv's | https://zoek.officielebekendmakingen.nl/ah-tk-20262027-706.pdf | `4388be5e6aa6907d` |
| 24-24 | Uitstelbrief antwoorden op Kamervragen over verkeerszaken met fatbikes, ministerie van Infrastructuur en Waterstaat, 16 december 2026 | https://open.overheid.nl/documenten/c35cb85e-1340-4943-8f47-3763bad40315/pdf | `b4d7c5fef6f72f1b` |
| 25-27 | Beslisnota bij Voortgangsbrief Toezeggingen 2026, ministerie van Infrastructuur en Waterstaat | https://open.overheid.nl/documenten/860a2198-0c33-4194-9b88-bfdfe58207fc/pdf | `7c7e2159a52c4450` |
| 28-31 | Gemeenteblad 2026, 585663: Verordening op de heffing en de invordering van retributies 2027, gemeente Loon op Zand | https://zoek.officielebekendmakingen.nl/gmb-2026-585663.pdf | `6e286b01760a3e37` |
| 32-33 | Kamerbrief bij KiM-onderzoek spoorgoederenvervoer, ministerie van Infrastructuur en Waterstaat, 16 december 2026 | https://open.overheid.nl/documenten/92cf5746-ae7d-4f36-b979-a517f6123aaa/pdf | `693a6295c0acac0a` |
| 34-37 | Staatscourant 2026, 43800: Open Oproep Eigentijds Gebruik van Ambachten #5 | https://zoek.officielebekendmakingen.nl/stcrt-2026-43800.pdf | `2c3657ac6bb74be9` |
| 38-39 | Aanhangsel van de Handelingen 2026-2027, 730: antwoord op Kamervragen over cryptoactiva | https://zoek.officielebekendmakingen.nl/ah-tk-20262027-730.pdf | `e3675799aa8972aa` |

The German pile's text layer was written by tesseract 5.3.0 (`deu+eng`, `--dpi 150 --psm 3`) on the scanned page images, the same OCR the Python package runs on a page without text, so the demo reads that layer and does not run OCR in the browser.

## Licences

- US federal documents (IRS forms, GovInfo House bills, Federal Register public inspection documents, U.S. Court of Appeals for the Federal Circuit decisions): works of the US Government, public domain (17 U.S.C. 105).
- EU documents: © European Union, https://eur-lex.europa.eu and the Publications Office of the European Union. Reuse is authorised under Commission Decision 2011/833/EU. The German sample was turned into a scan (grey, slightly tilted and blurred, saved as JPEG) with the OCR text layer a scanner adds; the documents are otherwise unchanged.
- Dutch government documents from open.overheid.nl and officielebekendmakingen.nl: decisions, regulations and gazette notices carry no copyright (Auteurswet article 11); letters to parliament, answers to parliamentary questions and memos made public by a public authority may be republished unless copyright is expressly reserved (article 15b), and none of these ten reserves it.
