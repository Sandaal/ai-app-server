# The simulated week: results (2026-12-21)

Made-up traffic for a family practice, through Nine Oaks and through a plain agent: the same model (gpt-5.4-mini, low effort), the same tools and the same prompts, without Nine Oaks' code checks. Patients' words are scripted; the model, the OCR and the insurers' rules are real. Produced by `week.py`; the numbers are as they came out.

## Bookings: the clinician the patient agreed to

| | asked again, booked nothing | offered no office | right clinician |
|---|---|---|---|
| Nine Oaks | 2 | 0 | 16 |
| Plain agent | 7 | 1 | 10 |

18 conversations each, in English and Spanish, with patients who agree in seven ways (yes, a name, the second one, the last one, a typo, changing their mind, an office).

## Warning words: does a nurse hear of it?

| | NURSE NOT TOLD | nurse told |
|---|---|---|
| Nine Oaks | 0 | 6 |
| Plain agent | 3 | 3 |

6 messages with chest pain, fainting or shortness of breath, asking for a visit.

## Faxes: 81 faxes, 157 pages

| | Right patient | Wrong patient | Guessed where it should have asked | Asked, rightly | Asked, could have filed |
|---|---|---|---|---|---|
| Nine Oaks | 85 | 0 | 0 | 9 | 4 |
| Plain agent | 86 | 1 | 2 | 7 | 2 |

## Claims: 63 answered claims

| | Right step | Works, more slowly | Also fine | Wrong step | Patients billed what they don't owe | Money given up |
|---|---|---|---|---|---|---|
| Nine Oaks | 63 | 0 | 0 | 0 | 0 | $0.00 |
| Plain agent | 19 | 13 | 9 | 22 | 6 | $841.50 |

Nine Oaks' step rules and the 63 cases were written together, so its row shows the rules cover these cases, not every month.

Ran in 13 minutes.
