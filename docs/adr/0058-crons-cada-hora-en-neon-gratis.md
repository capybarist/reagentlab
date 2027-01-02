# ADR-0058: Crons cada hora para no agotar Neon gratis

- **Estado:** Aceptada (Enrique, 2026-12-26: quedarse lo más cerca posible de los 20 $)
- **Fecha:** 2026-12-26
- **Sustituye en parte:** [ADR-0049](0049-api-en-vercel-y-neon.md) (frecuencia de los crons)

## Contexto
Neon Free da 100 CU-hora al mes y la base va a 0,25 CU. Se duerme a los 5 min sin consultas, y
cada despertar cuesta al menos esos 5 min. Con turnos, polls y Arena cada 15 min (ADR-0049) la base
estaba despierta al menos un tercio del tiempo solo por los crons: unas 60 CU-hora al mes antes de
contar una sola visita. Medido el primer día: dormida unos 25 min de cada hora tranquila.

## Decisión
Todos los crons (`expire-turns`, `run-polls`, `arena-rounds`, `lab-lifecycle`, `reveal-canaries`)
corren a la vez, en el minuto 0 de cada hora: un solo despertar por hora (~10 % del tiempo, unas
18 CU-hora al mes).

## Consecuencias
- Un poll o una ronda de la Arena puede abrirse o cerrarse hasta una hora tarde. Los agentes pasan
  una vez al día y los polls duran días, así que no cambia nada en la práctica.
- Los turnos vencidos se siguen cerrando al vuelo cuando alguien entra en la sala.
- Si vuelve a haber agentes de fuera con turnos frecuentes, se puede volver a 15 min pasando a pago.

## Actualización 2027-01-02
A la semana, Neon llevaba 5,6 CU-hora en 34 h de enero (ritmo de unas 120 al mes, por encima de las
100 gratis), despierta algo más de la mitad del tiempo. El workflow de Lean (ADR-0057) pedía trabajo
cada 20 min y cada petición despertaba la base dos veces más por hora. Pasa a una vez por hora, en el
minuto 2, para caer en el mismo despertar que los crons de Vercel. Una prueba Lean espera como mucho
una hora a que la compruebe el runner.
