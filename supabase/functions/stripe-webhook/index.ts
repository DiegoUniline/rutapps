import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { acreditarTimbresCheckout, acreditarTimbresFacturaPagada } from "../_shared/timbres.ts";
import { notifyBillingEvent } from "../_shared/billing-notify-utils.ts";
import { filasACancelarPorStripe, invoiceAffectsSubscription, invoiceMetadataPeriod } from "../_shared/billing-safety.ts";
import { claveIdempotencia } from "../_shared/stripeIdempotency.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, stripe-signature",
};

const TZ = "America/Mexico_City";

const log = (step: string, details?: any) =>
  console.log(`[STRIPE-WEBHOOK] ${step}${details ? ` — ${JSON.stringify(details)}` : ""}`);

function nowInMx(): Date {
  const s = new Date().toLocaleString("en-US", { timeZone: TZ });
  return new Date(s);
}

function lastDayOfCurrentMonthMx(): string {
  const now = nowInMx();
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return last.toISOString().slice(0, 10);
}

function getStripeId(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && "id" in value) {
    const id = (value as { id?: unknown }).id;
    return typeof id === "string" ? id : null;
  }
  return null;
}

function getSubPeriodEnd(sub: Stripe.Subscription): string | null {
  const itemEnd = (sub.items.data[0] as any)?.current_period_end;
  const subEnd = (sub as any)?.current_period_end;
  const unix = itemEnd ?? subEnd ?? sub.trial_end;
  return unix ? new Date(unix * 1000).toISOString() : null;
}

function getInvoicePeriod(invoice: Stripe.Invoice): { inicio: string; fin: string } {
  const linePeriod = invoice.lines?.data?.[0]?.period;
  const start = linePeriod?.start ?? (invoice as any).period_start ?? invoice.created;
  const end = linePeriod?.end ?? (invoice as any).period_end ?? invoice.created;
  return {
    inicio: new Date(start * 1000).toISOString().slice(0, 10),
    fin: new Date(end * 1000).toISOString().slice(0, 10),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!stripeKey || !webhookSecret) {
    return new Response("Missing config", { status: 500, headers: corsHeaders });
  }

  const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } }
  );

  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("No signature", { status: 400, headers: corsHeaders });

  const body = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
  } catch (err: any) {
    console.error("[STRIPE-WEBHOOK] Signature verification failed:", err.message);
    return new Response(`Bad signature: ${err.message}`, { status: 400, headers: corsHeaders });
  }

  log("Event received", { type: event.type, id: event.id });

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      // S-07: compra de timbres; se abona aquí aunque el cliente cierre la página de éxito.
      // Sesiones abonadas antes de S-07 traen credited=true.
      if (session.metadata?.type === "timbres_purchase" && session.metadata?.credited !== "true") {
        const saldo = await acreditarTimbresCheckout(supabase, session);
        log("Timbres checkout", { session: session.id, saldo });
      }
      const empresa_id = session.metadata?.empresa_id;
      const flow = session.metadata?.flow;
      const stripeSubId = typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id;
      const stripeCustomerId = typeof session.customer === "string"
        ? session.customer
        : session.customer?.id;

      // ── Flujo único MENSUAL / SEMESTRAL / ANUAL: alta vía setup mode.
      //    Creamos la suscripción aquí con trial_end + billing_cycle_anchor
      //    para que cualquier periodo comercial comience formalmente el día 1.
      if (empresa_id && flow === "trial_signup_setup" && session.mode === "setup") {
        const setupIntentId = typeof session.setup_intent === "string"
          ? session.setup_intent : session.setup_intent?.id;
        if (!setupIntentId) throw new Error("setup_intent ausente en session");
        const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
        const paymentMethodId = typeof setupIntent.payment_method === "string"
          ? setupIntent.payment_method : setupIntent.payment_method?.id;
        if (!paymentMethodId || !stripeCustomerId) throw new Error("PM o customer ausente");

        await stripe.customers.update(stripeCustomerId, {
          invoice_settings: { default_payment_method: paymentMethodId },
        });

        const planSlug = session.metadata?.plan_slug || "";
        const planIdMeta = session.metadata?.plan_id;
        const qty = parseInt(session.metadata?.num_usuarios || "1", 10);
        const billingPeriod = session.metadata?.billing_period || "mensual";
        const PERIOD_CONFIG: Record<string, { months: number; discountPct: number }> = {
          mensual: { months: 1, discountPct: 0 },
          semestral: { months: 6, discountPct: 10 },
          anual: { months: 12, discountPct: 15 },
        };
        const periodCfg = PERIOD_CONFIG[billingPeriod] || PERIOD_CONFIG.mensual;
        const { data: planRow } = await supabase
          .from("subscription_plans")
          .select("usuarios_incluidos, stripe_price_id, stripe_price_id_extra")
          .eq("id", planIdMeta).maybeSingle();
        if (!planRow?.stripe_price_id) throw new Error("Plan sin stripe_price_id");

        const getOrCreatePeriodPrice = async (basePriceId: string): Promise<string> => {
          if (periodCfg.months === 1 && periodCfg.discountPct === 0) return basePriceId;
          const lookupKey = `${basePriceId}_${billingPeriod}_v1`;
          const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
          if (existing.data.length > 0) return existing.data[0].id;

          const base = await stripe.prices.retrieve(basePriceId);
          const baseAmount = base.unit_amount || 0;
          if (baseAmount <= 0) throw new Error("Precio base inválido para periodo");

          const totalAmount = Math.round(
            baseAmount * periodCfg.months * (1 - periodCfg.discountPct / 100),
          );
          const newPrice = await stripe.prices.create({
            currency: base.currency,
            product: base.product as string,
            unit_amount: totalAmount,
            recurring: { interval: "month", interval_count: periodCfg.months },
            lookup_key: lookupKey,
            nickname: `${billingPeriod} (${periodCfg.discountPct}% off)`,
          });
          return newPrice.id;
        };

        const items: Stripe.SubscriptionCreateParams.Item[] = [];
        const mainPriceId = await getOrCreatePeriodPrice(planRow.stripe_price_id);
        if (planSlug && planRow.stripe_price_id_extra) {
          items.push({ price: mainPriceId, quantity: 1 });
          const extras = Math.max(0, qty - (planRow.usuarios_incluidos || 0));
          if (extras > 0) {
            const extraPriceId = await getOrCreatePeriodPrice(planRow.stripe_price_id_extra);
            items.push({ price: extraPriceId, quantity: extras });
          }
        } else {
          items.push({ price: mainPriceId, quantity: qty });
        }

        // trial_end = momento del evento + 7 días. Fase 3: se toma `event.created` (igual en
        // cada reenvío del mismo evento, segundos de diferencia con «ahora») para que los
        // parámetros sean idénticos y la clave de idempotencia evite una 2ª suscripción.
        const trialEndUnix = event.created + 7 * 86400;
        // billing_cycle_anchor = 1° del mes siguiente al fin de trial, 09:00 CDMX
        // (= 15:00 UTC; D-057: todos los cobros a las 9:00 am CDMX).
        const trialEndDate = new Date(trialEndUnix * 1000);
        const cdmxFmt = new Intl.DateTimeFormat("en-CA", {
          timeZone: TZ, year: "numeric", month: "2-digit",
        }).formatToParts(trialEndDate);
        const trialYear = parseInt(cdmxFmt.find(p => p.type === "year")!.value, 10);
        const trialMonth = parseInt(cdmxFmt.find(p => p.type === "month")!.value, 10);
        // primer día del mes siguiente, 09:00 CDMX (= 15:00 UTC, D-057)
        const nextMonth = trialMonth === 12 ? 1 : trialMonth + 1;
        const nextYear = trialMonth === 12 ? trialYear + 1 : trialYear;
        const anchorIso = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T15:00:00.000Z`;
        const anchorUnix = Math.floor(new Date(anchorIso).getTime() / 1000);

        const newSub = await stripe.subscriptions.create({
          customer: stripeCustomerId,
          items,
          default_payment_method: paymentMethodId,
          trial_end: trialEndUnix,
          billing_cycle_anchor: anchorUnix,
          proration_behavior: "create_prorations",
          collection_method: "charge_automatically",
          metadata: {
            empresa_id,
            plan_id: planIdMeta || "",
            plan_slug: planSlug,
            num_usuarios: String(qty),
            billing_period: billingPeriod,
            flow: "trial_signup_setup",
            alignment: "first_of_month_cdmx",
          },
        }, {
          // Fase 3: Stripe reenvía el webhook si no recibe 2xx; la misma sesión no crea 2 suscripciones (24 h).
          idempotencyKey: claveIdempotencia("alta-sub", [session.id], { fecha: null }),
        });

        await supabase
          .from("subscriptions")
          .update({
            status: "trial",
            trial_ends_at: new Date(trialEndUnix * 1000).toISOString(),
            current_period_end: anchorIso,
            fecha_vencimiento: anchorIso.slice(0, 10),
            acceso_bloqueado: false,
            stripe_subscription_id: newSub.id,
            stripe_customer_id: stripeCustomerId,
            stripe_payment_method_id: paymentMethodId,
            cancel_at_period_end: false,
            terms_accepted_at: session.metadata?.accepted_terms_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("empresa_id", empresa_id);
        log("Trial signup (setup→sub) created", { empresa_id, subId: newSub.id, trialEndUnix, anchorUnix, billingPeriod });
      }
      // ── Flujo viejo: semestral/anual con mode=subscription ──
      else if (empresa_id && flow === "trial_signup" && stripeSubId) {
        const stripeSub = await stripe.subscriptions.retrieve(stripeSubId);
        const trialEndsAt = stripeSub.trial_end
          ? new Date(stripeSub.trial_end * 1000).toISOString()
          : null;
        const cpeUnix = stripeSub.items.data[0]?.current_period_end ?? stripeSub.trial_end;
        const currentPeriodEnd = cpeUnix ? new Date(cpeUnix * 1000).toISOString() : null;
        const paymentMethodId = typeof stripeSub.default_payment_method === "string"
          ? stripeSub.default_payment_method
          : (stripeSub.default_payment_method as any)?.id ?? null;

        await supabase
          .from("subscriptions")
          .update({
            status: "trial",
            trial_ends_at: trialEndsAt,
            current_period_end: currentPeriodEnd,
            fecha_vencimiento: currentPeriodEnd?.slice(0, 10),
            acceso_bloqueado: false,
            stripe_subscription_id: stripeSubId,
            stripe_customer_id: stripeCustomerId ?? undefined,
            stripe_payment_method_id: paymentMethodId,
            cancel_at_period_end: false,
            terms_accepted_at: session.metadata?.accepted_terms_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("empresa_id", empresa_id);
        log("Trial signup completed (card on file)", { empresa_id, trialEndsAt, paymentMethodId });
      }
      // ── Flujo viejo: pago inmediato (upgrades) ──
      else if (empresa_id && session.payment_status === "paid") {
        const stripeSub = stripeSubId ? await stripe.subscriptions.retrieve(stripeSubId) : null;
        const currentPeriodEnd = stripeSub ? getSubPeriodEnd(stripeSub) : null;
        const venc = currentPeriodEnd?.slice(0, 10) ?? lastDayOfCurrentMonthMx();
        const planIdMeta = session.metadata?.plan_id || stripeSub?.metadata?.plan_id || null;
        const numUsuariosMeta = session.metadata?.num_usuarios || stripeSub?.metadata?.num_usuarios || null;
        const paymentMethodId = stripeSub
          ? getStripeId(stripeSub.default_payment_method)
          : null;
        const updatePayload: any = {
          status: "active",
          fecha_vencimiento: venc,
          acceso_bloqueado: false,
          stripe_subscription_id: stripeSubId ?? undefined,
          stripe_customer_id: stripeCustomerId ?? undefined,
          current_period_end: currentPeriodEnd ?? venc,
          cancel_at_period_end: stripeSub?.cancel_at_period_end ?? false,
          updated_at: new Date().toISOString(),
        };
        if (planIdMeta) updatePayload.plan_id = planIdMeta;
        if (numUsuariosMeta) updatePayload.max_usuarios = parseInt(numUsuariosMeta, 10);
        if (paymentMethodId) updatePayload.stripe_payment_method_id = paymentMethodId;
        const { error } = await supabase
          .from("subscriptions")
          .update(updatePayload)
          .eq("empresa_id", empresa_id);
        if (error) log("Update error", error);
        else log("Access granted via checkout", { empresa_id, venc, stripeSubId, planIdMeta, numUsuariosMeta });
      }
    }

    // ── Sincroniza estado, cancel_at_period_end y fechas en cada cambio en Stripe ──
    if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.created") {
      const sub = event.data.object as Stripe.Subscription;
      const empresa_id = sub.metadata?.empresa_id;
      if (empresa_id) {
        const trialEndsAt = sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null;
        const cpe = getSubPeriodEnd(sub);
        const cpsUnix = (sub.items.data[0] as any)?.current_period_start ?? (sub as any)?.current_period_start;
        const cps = cpsUnix ? new Date(cpsUnix * 1000).toISOString().slice(0, 10) : null;
        const paymentMethodId = typeof sub.default_payment_method === "string"
          ? sub.default_payment_method
          : (sub.default_payment_method as any)?.id ?? null;

        // D-057: Stripe pone «trialing» también a suscripciones YA PAGADAS cuando solo se
        // les movió la fecha/hora de cobro (restauración D-017 o ajuste a las 9:00 am CDMX).
        // Esas siguen siendo clientes activos: no se marcan «prueba» en RutApp.
        let sigueActivaEnTrial = false;
        if (sub.status === "trialing") {
          const md = sub.metadata || {};
          if (md.reanchor_9am_cdmx === "true" || md.restored_from_subscription || md.restoration_no_charge_before) {
            sigueActivaEnTrial = true;
          } else {
            const { data: actual } = await supabase
              .from("subscriptions")
              .select("status")
              .eq("empresa_id", empresa_id)
              .maybeSingle();
            sigueActivaEnTrial = actual?.status === "active";
          }
        }

        let internalStatus: string | null = null;
        if (sub.status === "trialing") internalStatus = sigueActivaEnTrial ? "active" : "trial";
        else if (sub.status === "active") internalStatus = "active";
        else if (sub.status === "past_due") internalStatus = "past_due";
        else if (sub.status === "canceled") internalStatus = "cancelled";
        else if (sub.status === "incomplete" || sub.status === "incomplete_expired") internalStatus = "pending_payment_method";

        const payload: any = {
          cancel_at_period_end: !!sub.cancel_at_period_end,
          updated_at: new Date().toISOString(),
        };
        if (internalStatus) payload.status = internalStatus;
        if (trialEndsAt && !sigueActivaEnTrial) payload.trial_ends_at = trialEndsAt;
        if (cpe) {
          payload.current_period_end = cpe;
          payload.fecha_vencimiento = cpe.slice(0, 10);
        }
        if (cps) payload.current_period_start = cps;
        if (paymentMethodId) payload.stripe_payment_method_id = paymentMethodId;

        // Recompute max_usuarios from items: base (qty 1) + extras (qty N) OR legacy single item
        try {
          const { data: subRow } = await supabase
            .from("subscriptions")
            .select("plan_id")
            .eq("empresa_id", empresa_id)
            .maybeSingle();
          if (subRow?.plan_id) {
            const { data: planRow } = await supabase
              .from("subscription_plans")
              .select("slug, usuarios_incluidos, stripe_price_id, stripe_price_id_extra")
              .eq("id", subRow.plan_id)
              .maybeSingle();
            if (planRow?.slug && planRow.stripe_price_id_extra) {
              const baseItem = sub.items.data.find((it: any) => it.price?.id === planRow.stripe_price_id);
              const extraItem = sub.items.data.find((it: any) => it.price?.id === planRow.stripe_price_id_extra);
              const baseQty = baseItem ? 1 : 0;
              const extraQty = extraItem?.quantity || 0;
              if (baseItem) {
                payload.max_usuarios = (planRow.usuarios_incluidos || 0) + extraQty;
                payload.legacy_pricing = false;
              }
            } else {
              // legacy single-item
              const q = sub.items.data[0]?.quantity;
              if (typeof q === "number" && q > 0) payload.max_usuarios = q;
            }
          }
        } catch (e) {
          log("max_usuarios recompute skipped", (e as Error).message);
        }

        await supabase.from("subscriptions").update(payload).eq("empresa_id", empresa_id);
        log("Subscription synced", { empresa_id, status: internalStatus, cancel_at_period_end: sub.cancel_at_period_end, max_usuarios: payload.max_usuarios });
      }
    }


    if (event.type === "invoice.paid" || event.type === "invoice.payment_succeeded") {
      const invoice = event.data.object as Stripe.Invoice;
      // Timbres incluidos en la factura: se abonan solo al pagarse (una vez por factura).
      const saldoTimbres = await acreditarTimbresFacturaPagada(supabase, invoice);
      if (saldoTimbres !== null) log("Timbres factura", { invoice: invoice.id, saldo: saldoTimbres });
      const isAdditionalCharge = invoice.metadata?.tipo === "additional_charge" ||
        invoice.metadata?.affects_subscription === "0";
      const invoiceType = isAdditionalCharge ? "additional_charge" : "subscription_renewal";
      const stripeCustomerId = typeof invoice.customer === "string"
        ? invoice.customer
        : invoice.customer?.id;
      const stripeSubId = typeof (invoice as any).subscription === "string"
        ? (invoice as any).subscription
        : (invoice as any).subscription?.id ||
          getStripeId((invoice as any).parent?.subscription_details?.subscription);
      const affectsSubscription = invoiceAffectsSubscription(invoice.metadata, stripeSubId);

      let empresa_id: string | null = invoice.metadata?.empresa_id ?? null;
      let stripeSubForInvoice: Stripe.Subscription | null = null;
      if (!empresa_id && stripeSubId) {
        const { data } = await supabase
          .from("subscriptions")
          .select("empresa_id")
          .eq("stripe_subscription_id", stripeSubId)
          .maybeSingle();
        empresa_id = data?.empresa_id ?? null;
      }
      if (!empresa_id && stripeSubId) {
        stripeSubForInvoice = await stripe.subscriptions.retrieve(stripeSubId);
        empresa_id = stripeSubForInvoice.metadata?.empresa_id ?? null;
      }
      if (!empresa_id && stripeCustomerId) {
        const { data } = await supabase
          .from("subscriptions")
          .select("empresa_id")
          .eq("stripe_customer_id", stripeCustomerId)
          .maybeSingle();
        empresa_id = data?.empresa_id ?? null;
      }

      if (empresa_id) {
        const subMetadata = stripeSubForInvoice?.metadata ?? {};
        const mesesRaw = invoice.metadata?.meses;
        const meses = mesesRaw ? parseInt(mesesRaw, 10) : 0;
        const planIdMeta = invoice.metadata?.plan_id || subMetadata.plan_id || null;
        const descPctMeta = invoice.metadata?.descuento_pct ? parseFloat(invoice.metadata.descuento_pct) : null;
        const descPermanente = invoice.metadata?.descuento_permanente === "1";
        const numUsuariosMetaRaw = isAdditionalCharge
          ? invoice.metadata?.cantidad || null
          : invoice.metadata?.num_usuarios || subMetadata.num_usuarios || null;
        const { data: subRow } = await supabase
          .from("subscriptions")
          .select("id, current_period_end, max_usuarios, plan_id")
          .eq("empresa_id", empresa_id)
          .maybeSingle();
        const numUsuariosMeta = numUsuariosMetaRaw ? parseInt(numUsuariosMetaRaw, 10) : (subRow?.max_usuarios ?? null);

        const explicitPeriod = invoiceMetadataPeriod(invoice.metadata);
        let venc = subRow?.current_period_end?.slice(0, 10) || "";
        if (affectsSubscription && explicitPeriod) {
          venc = explicitPeriod.fin;
        } else if (affectsSubscription && meses > 0) {
          const today = nowInMx();
          const currentEnd = subRow?.current_period_end ? new Date(subRow.current_period_end) : today;
          const base = currentEnd > today ? currentEnd : today;
          const extended = new Date(base);
          extended.setMonth(extended.getMonth() + meses);
          venc = extended.toISOString().slice(0, 10);
        } else if (affectsSubscription) {
          if (!stripeSubForInvoice && stripeSubId) {
            stripeSubForInvoice = await stripe.subscriptions.retrieve(stripeSubId);
          }
          const cpe = stripeSubForInvoice ? getSubPeriodEnd(stripeSubForInvoice) : null;
          venc = cpe ? cpe.slice(0, 10) : lastDayOfCurrentMonthMx();
        }

        if (affectsSubscription) {
          const periodoFromInvoice = getInvoicePeriod(invoice);
          const updatePayload: any = {
            status: "active",
            fecha_vencimiento: venc,
            acceso_bloqueado: false,
            current_period_start: explicitPeriod?.inicio || periodoFromInvoice.inicio,
            current_period_end: explicitPeriod?.fin || (stripeSubForInvoice ? getSubPeriodEnd(stripeSubForInvoice) ?? venc : venc),
            updated_at: new Date().toISOString(),
          };
          if (stripeCustomerId) updatePayload.stripe_customer_id = stripeCustomerId;
          if (stripeSubId) updatePayload.stripe_subscription_id = stripeSubId;
          if (planIdMeta) updatePayload.plan_id = planIdMeta;
          if (numUsuariosMeta) updatePayload.max_usuarios = numUsuariosMeta;
          if (descPermanente && descPctMeta !== null) {
            updatePayload.descuento_porcentaje = descPctMeta;
          } else if (descPctMeta !== null && !descPermanente) {
            updatePayload.descuento_porcentaje = 0;
          }

          await supabase
            .from("subscriptions")
            .update(updatePayload)
            .eq("empresa_id", empresa_id);
        }

        if (invoice.id) {
          const { count } = await supabase
            .from("facturas")
            .select("id", { count: "exact", head: true })
            .eq("stripe_invoice_id", invoice.id);

          if (!count) {
            const stripePeriodo = getInvoicePeriod(invoice);
            const periodo = explicitPeriod || (isAdditionalCharge ? {
              inicio: invoice.metadata?.periodo_inicio || stripePeriodo.inicio,
              fin: invoice.metadata?.periodo_fin || stripePeriodo.fin,
            } : stripePeriodo);
            const total = (invoice.total ?? invoice.amount_paid ?? invoice.amount_due ?? 0) / 100;
            const precioMeta = Number(invoice.metadata?.precio_unitario);
            await supabase.from("facturas").insert({
              empresa_id,
              suscripcion_id: subRow?.id ?? null,
              concepto: invoice.description || (isAdditionalCharge ? "Cargo adicional Rutapp" : null),
              periodo_inicio: periodo.inicio,
              periodo_fin: periodo.fin,
              num_usuarios: numUsuariosMeta ?? 1,
              precio_unitario: Number.isFinite(precioMeta) && precioMeta > 0
                ? precioMeta
                : numUsuariosMeta ? total / numUsuariosMeta : total,
              subtotal: total,
              total,
              estado: "pagada",
              tipo: invoiceType,
              fecha_emision: invoice.created ? new Date(invoice.created * 1000).toISOString() : new Date().toISOString(),
              fecha_pago: new Date().toISOString(),
              stripe_invoice_id: invoice.id,
              es_prorrateo: false,
            });
          }

          const { error: pagadaErr } = await supabase
            .from("facturas")
            .update({
              numero_factura: (invoice as any).number || undefined,
              estado: "pagada",
              fecha_pago: new Date().toISOString(),
              stripe_payment_intent_id: typeof (invoice as any).payment_intent === "string" ? (invoice as any).payment_intent : null,
            })
            .eq("stripe_invoice_id", invoice.id);
          // CRÍTICO: si esto falla en silencio, la factura queda 'pendiente' y
          // daily-billing podría bloquear a un cliente que SÍ pagó. Lanzamos el
          // error para responder != 200 y que Stripe reenvíe el webhook hasta
          // que la factura quede marcada 'pagada'.
          if (pagadaErr) {
            throw new Error(`No se pudo marcar factura pagada (${invoice.id}): ${pagadaErr.message}`);
          }
        }

        // ── Auto-cerrar solicitudes de pago por transferencia que este cobro ya cubre ──
        // Escenario: el cliente pidió pagar por transferencia (se creó una fila en
        // `solicitudes_pago` con status='pendiente') pero el cobro terminó saliendo
        // por Stripe. Antes esa solicitud quedaba pendiente para siempre y el cliente
        // seguía viendo "Se activará tu servicio cuando confirmemos el pago por
        // transferencia" aunque YA había pagado. Aquí la cerramos automáticamente.
        //
        // Coincidencia por MONTO EXACTO (centavos) para no cerrar transferencias
        // legítimas de otro concepto. No mueve dinero: solo actualiza el estado local.
        if (affectsSubscription) try {
          const montoPagado = invoice.amount_paid ?? invoice.total ?? 0; // centavos
          if (montoPagado > 0) {
            const folio = (invoice as any).number || invoice.id;
            const { data: closed, error: closeErr } = await supabase
              .from("solicitudes_pago")
              .update({
                status: "aprobado",
                fecha_aprobacion: new Date().toISOString(),
                notas_admin: `Cubierto automáticamente por pago Stripe ${folio}`,
              })
              .eq("empresa_id", empresa_id)
              .eq("tipo", "suscripcion")
              .eq("status", "pendiente")
              .eq("monto_centavos", montoPagado)
              .select("id");
            if (closeErr) {
              log("Auto-cierre solicitudes error", closeErr.message);
            } else if (closed?.length) {
              log("Solicitudes transferencia auto-cerradas", { empresa_id, count: closed.length, folio });
            }
          }
        } catch (e) {
          console.error("[STRIPE-WEBHOOK] Auto-cierre de solicitudes falló:", e);
        }

        log(affectsSubscription ? "Access renewed via invoice" : "Standalone invoice paid; subscription unchanged", {
          empresa_id,
          invoice: invoice.id,
          venc,
          meses,
          planIdMeta,
          descPermanente,
        });

        // ── Notify client + admins (real-time, per attempt) ──
        try {
          const { data: waConfig } = await supabase
            .from("whatsapp_config")
            .select("api_token")
            .order("created_at", { ascending: true })
            .limit(1)
            .maybeSingle();
          const { data: empresaRow } = await supabase
            .from("empresas").select("nombre").eq("id", empresa_id).maybeSingle();
          const { data: profileRow } = await supabase
            .from("profiles").select("user_id, nombre, telefono")
            .eq("empresa_id", empresa_id).limit(1).maybeSingle();
          let clienteEmail = invoice.customer_email || "";
          let clienteNombre = profileRow?.nombre || "";
          let clienteTelefono = profileRow?.telefono || "";
          if (!clienteEmail && profileRow?.user_id) {
            const { data: u } = await supabase.auth.admin.getUserById(profileRow.user_id);
            clienteEmail = u?.user?.email || "";
          }
          const todayMx = new Date().toLocaleDateString("es-MX", { timeZone: TZ });
          await notifyBillingEvent(supabase, waConfig?.api_token, {
            evento: "cobro_exitoso",
            empresaId: empresa_id,
            empresa: empresaRow?.nombre || "",
            clienteNombre,
            clienteEmail,
            clienteTelefono,
            monto: `$${((invoice.amount_paid ?? invoice.total ?? 0) / 100).toLocaleString("es-MX")} MXN`,
            amountCents: invoice.amount_paid ?? invoice.total ?? 0,
            numUsuarios: numUsuariosMeta ?? undefined,
            folio: (invoice as any).number || null,
            invoiceUrl: invoice.hosted_invoice_url || null,
            fecha: todayMx,
            fechaVigencia: affectsSubscription ? venc : undefined,
            idempotencyKey: `inv-${invoice.id}-paid-${event.id}`,
          });
        } catch (e) {
          console.error("[STRIPE-WEBHOOK] Client/admin notify (success) failed:", e);
        }
      }
    }

    if (event.type === "invoice.payment_failed") {
      const invoice = event.data.object as Stripe.Invoice;
      const isAdditionalCharge = invoice.metadata?.tipo === "additional_charge" ||
        invoice.metadata?.affects_subscription === "0";
      const stripeCustomerId = typeof invoice.customer === "string"
        ? invoice.customer
        : invoice.customer?.id;
      const stripeSubId = typeof (invoice as any).subscription === "string"
        ? (invoice as any).subscription
        : (invoice as any).subscription?.id ||
          getStripeId((invoice as any).parent?.subscription_details?.subscription);

      let empresa_id: string | null = invoice.metadata?.empresa_id ?? null;
      if (!empresa_id && stripeSubId) {
        const { data } = await supabase
          .from("subscriptions").select("empresa_id")
          .eq("stripe_subscription_id", stripeSubId).maybeSingle();
        empresa_id = data?.empresa_id ?? null;
      }
      if (!empresa_id && stripeCustomerId) {
        const { data } = await supabase
          .from("subscriptions").select("empresa_id")
          .eq("stripe_customer_id", stripeCustomerId).maybeSingle();
        empresa_id = data?.empresa_id ?? null;
      }

      if (empresa_id) {
        // ── Registrar la factura como PENDIENTE si aún no existe ──
        // Antes, el webhook SOLO creaba la fila en `facturas` cuando la factura
        // se PAGABA (invoice.paid). Las impagas quedaban invisibles para el
        // sistema (no aparecían en "Mi Suscripción", no salía el aviso de gracia
        // y daily-billing nunca podía aplicar los 3 días → suspensión).
        //
        // NO mueve dinero: solo INSERTA una fila en la BD. Stripe sigue cobrando
        // y reintentando por su cuenta, así que esto no puede cobrar doble ni
        // dejar de cobrar. Es idempotente (por stripe_invoice_id): si ya existe
        // —o cuando luego se pague— no se duplica; invoice.paid la vuelve 'pagada'.
        try {
          const totalFac = (invoice.total ?? invoice.amount_due ?? 0) / 100;
          if (invoice.id && totalFac > 0) {
            const { count } = await supabase
              .from("facturas")
              .select("id", { count: "exact", head: true })
              .eq("stripe_invoice_id", invoice.id);
            if (!count) {
              const { data: subRow } = await supabase
                .from("subscriptions").select("id, max_usuarios")
                .eq("empresa_id", empresa_id).maybeSingle();
              let nUsers = isAdditionalCharge
                ? parseInt(invoice.metadata?.cantidad || "0", 10)
                : invoice.metadata?.num_usuarios ? parseInt(invoice.metadata.num_usuarios, 10) : 0;
              if (!nUsers) { for (const l of invoice.lines?.data ?? []) nUsers += (l as any).quantity ?? 0; }
              if (!nUsers) nUsers = subRow?.max_usuarios ?? 1;
              const stripePeriodo = getInvoicePeriod(invoice);
              const explicitPeriod = invoiceMetadataPeriod(invoice.metadata);
              const periodo = explicitPeriod || (isAdditionalCharge ? {
                inicio: invoice.metadata?.periodo_inicio || stripePeriodo.inicio,
                fin: invoice.metadata?.periodo_fin || stripePeriodo.fin,
              } : stripePeriodo);
              const created = invoice.created ? new Date(invoice.created * 1000) : new Date();
              const venc = new Date(created.getTime() + 3 * 86400000); // 3 días de gracia
              const precioMeta = Number(invoice.metadata?.precio_unitario);
              await supabase.from("facturas").insert({
                empresa_id,
                suscripcion_id: subRow?.id ?? null,
                concepto: invoice.description || (isAdditionalCharge ? "Cargo adicional Rutapp" : null),
                periodo_inicio: periodo.inicio,
                periodo_fin: periodo.fin,
                num_usuarios: nUsers,
                precio_unitario: Number.isFinite(precioMeta) && precioMeta > 0
                  ? precioMeta
                  : nUsers > 0 ? Math.round((totalFac / nUsers) * 100) / 100 : totalFac,
                subtotal: totalFac,
                total: totalFac,
                estado: "pendiente",
                tipo: isAdditionalCharge ? "additional_charge" : "subscription_renewal",
                fecha_emision: created.toISOString(),
                fecha_vencimiento: venc.toISOString(),
                stripe_invoice_id: invoice.id,
                es_prorrateo: false,
              });
              log("Factura pendiente creada (payment_failed)", { empresa_id, invoice: invoice.id, total: totalFac });
            }
          }
        } catch (e) {
          console.error("[STRIPE-WEBHOOK] No se pudo crear factura pendiente:", e);
        }

        try {
          const { data: waConfig } = await supabase
            .from("whatsapp_config").select("api_token")
            .order("created_at", { ascending: true }).limit(1).maybeSingle();
          const { data: empresaRow } = await supabase
            .from("empresas").select("nombre").eq("id", empresa_id).maybeSingle();
          const { data: profileRow } = await supabase
            .from("profiles").select("user_id, nombre, telefono")
            .eq("empresa_id", empresa_id).limit(1).maybeSingle();
          let clienteEmail = invoice.customer_email || "";
          let clienteNombre = profileRow?.nombre || "";
          let clienteTelefono = profileRow?.telefono || "";
          if (!clienteEmail && profileRow?.user_id) {
            const u = await supabase.auth.admin.getUserById(profileRow.user_id);
            clienteEmail = u.data?.user?.email || "";
          }
          const intento = invoice.attempt_count ?? undefined;
          const lastErr =
            (invoice as any).last_finalization_error?.message ||
            (invoice as any).last_payment_error?.message ||
            `Stripe status: ${invoice.status}`;
          const todayMx = new Date().toLocaleDateString("es-MX", { timeZone: TZ });

          await notifyBillingEvent(supabase, waConfig?.api_token, {
            evento: "cobro_fallido",
            empresaId: empresa_id,
            empresa: empresaRow?.nombre || "",
            clienteNombre,
            clienteEmail,
            clienteTelefono,
            monto: `$${((invoice.amount_due ?? 0) / 100).toLocaleString("es-MX")} MXN`,
            amountCents: invoice.amount_due ?? 0,
            folio: (invoice as any).number || null,
            invoiceUrl: invoice.hosted_invoice_url || null,
            enlacePago: invoice.hosted_invoice_url || null,
            fecha: todayMx,
            intento,
            detalle: lastErr,
            idempotencyKey: `inv-${invoice.id}-failed-${event.id}`,
          });
          log("Payment failed notified", { empresa_id, intento, invoice: invoice.id });
        } catch (e) {
          console.error("[STRIPE-WEBHOOK] Client/admin notify (failed) error:", e);
        }
      }
    }



    // Factura anulada en Stripe → se cancela aquí (nunca una ya pagada) y se detienen sus reintentos.
    if (event.type === "invoice.voided") {
      const invoice = event.data.object as Stripe.Invoice;
      const { data: canceladas, error: voidErr } = await supabase
        .from("facturas")
        .update({ estado: "cancelada", fecha_pago: null })
        .eq("stripe_invoice_id", invoice.id)
        .not("estado", "in", "(pagada,cancelada)")
        .select("id");
      if (voidErr) throw voidErr;
      const { error: retryErr } = await supabase
        .from("cobro_reintentos")
        .update({
          estado: "procesado",
          ultimo_error: "Detenido: factura anulada en Stripe",
          procesado_at: new Date().toISOString(),
        })
        .eq("stripe_invoice_id", invoice.id)
        .eq("estado", "pendiente");
      if (retryErr) console.error("[STRIPE-WEBHOOK] Stop retries on void failed:", retryErr);
      log("Invoice voided", { invoice: invoice.id, canceladas: canceladas?.length ?? 0 });
    }

    if (event.type === "customer.subscription.deleted") {
      const sub = event.data.object as Stripe.Subscription;
      const empresa_id = sub.metadata?.empresa_id || null;
      // Se busca por el id de la suscripción (aunque falte la metadata) y por la empresa;
      // nunca se cancela una fila que ya está ligada a OTRA suscripción (p. ej. reemplazo D-017).
      const { data: porSub, error: errSub } = await supabase
        .from("subscriptions")
        .select("id, empresa_id, stripe_subscription_id")
        .eq("stripe_subscription_id", sub.id);
      if (errSub) throw errSub;
      let filas = porSub ?? [];
      if (empresa_id) {
        const { data: porEmpresa, error: errEmp } = await supabase
          .from("subscriptions")
          .select("id, empresa_id, stripe_subscription_id")
          .eq("empresa_id", empresa_id);
        if (errEmp) throw errEmp;
        filas = filas.concat(porEmpresa ?? []);
      }
      const ids = filasACancelarPorStripe(filas, sub.id, empresa_id);
      if (ids.length > 0) {
        const { error: errUpd } = await supabase
          .from("subscriptions")
          .update({
            status: "cancelled",
            cancel_at_period_end: false,
            acceso_bloqueado: true,
            updated_at: new Date().toISOString(),
          })
          .in("id", ids);
        if (errUpd) throw errUpd;
      }
      log("Subscription cancelled", { stripe_subscription: sub.id, empresa_id, filas: ids.length });
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("[STRIPE-WEBHOOK] Handler error:", error);
    return new Response(JSON.stringify({ error: error?.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
