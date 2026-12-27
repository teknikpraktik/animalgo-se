# Typsnitt

| Fil | Typsnitt | Axlar | Licens | Källa |
| --- | --- | --- | --- | --- |
| `fraunces-soft-latin-1.woff2` (55 kB) | Fraunces (latin, inkl. å ä ö é ü) | `opsz` 9–144, `wght` 600–900, `WONK` 0–1; `SOFT` låst till 100 | SIL Open Font License 1.1, se `OFL-Fraunces.txt` | The Fraunces Project Authors, via `@fontsource-variable/fraunces` 6.0.1 |
| `nunito-sans-latin-1.woff2` (26 kB) | Nunito Sans (latin, inkl. å ä ö é ü) | `wght` 400–800 | SIL Open Font License 1.1, se `OFL-NunitoSans.txt` | The Nunito Sans Project Authors, via `@fontsource-variable/nunito-sans` 6.0.1 |

Självhostade (inga externa typsnittsanrop) och förcachade av service workern, så att de finns utan nät. Filerna är beskurna till latinska
tecken med fontTools (`varLib.instancer` och `subset`). Byts en fil ut ska den få ett nytt namn: `/fonts/` cachas som oföränderligt.
