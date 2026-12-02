-- D-072 (dueño, 2026-12-02): una factura por cargo de Stripe.
-- Stripe manda casi al mismo tiempo invoice.paid e invoice.payment_succeeded; los dos avisos revisaban «¿ya existe?»
-- antes de que el otro guardara y ambos insertaban (stripe-webhook). Desde el 22-nov: 20 facturas duplicadas,
-- $15,744.39 registrados de más (el cobro a la tarjeta fue uno solo en cada caso).
-- 1) Respaldo de las filas sobrantes. 2) Se borran (se queda la primera registrada). 3) Índice único: el segundo
-- insert del mismo cargo falla y el webhook ya lo ignora (no revisa el error del insert y luego actualiza por
-- stripe_invoice_id). Varias facturas sin cargo de Stripe (NULL) siguen permitidas.
-- Ninguna fila sobrante tiene comisión interna, comisión de partner ni reintento ligado (verificado 2026-12-02).

CREATE TABLE IF NOT EXISTS public.facturas_duplicadas_respaldo (LIKE public.facturas INCLUDING DEFAULTS);
ALTER TABLE public.facturas_duplicadas_respaldo ADD COLUMN IF NOT EXISTS respaldado_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.facturas_duplicadas_respaldo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.facturas_duplicadas_respaldo FROM PUBLIC, anon, authenticated;

WITH sobrantes AS (
  SELECT id FROM (
    SELECT f.id, row_number() OVER (PARTITION BY f.stripe_invoice_id ORDER BY f.creado_en, f.id) AS rn
      FROM public.facturas f
     WHERE f.stripe_invoice_id IS NOT NULL
  ) x WHERE rn > 1
)
INSERT INTO public.facturas_duplicadas_respaldo
SELECT f.*, now() FROM public.facturas f WHERE f.id IN (SELECT id FROM sobrantes);

DELETE FROM public.facturas f
 WHERE f.id IN (SELECT id FROM public.facturas_duplicadas_respaldo);

CREATE UNIQUE INDEX IF NOT EXISTS facturas_stripe_invoice_id_key ON public.facturas (stripe_invoice_id);
