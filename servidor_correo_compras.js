import express from 'express';
import cors from 'cors';

/**
 * Servidor ligero para enviar notificaciones automáticas de compras
 * de Boutique DULCE (Boutique & Atelier) por correo electrónico.
 *
 * Requisitos:
 *   npm install express cors
 *   Variables de entorno:
 *     RESEND_API_KEY=re_tu_clave_de_resend
 *     FROM_EMAIL="Boutique DULCE <onboarding@resend.dev>"
 *     DEFAULT_ALERT_EMAIL="jonarosales92@gmail.com"
 *     PORT=3001
 */

const app = express();
const PORT = process.env.PORT || 3001;
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const FROM_EMAIL = process.env.FROM_EMAIL || 'Boutique DULCE <onboarding@resend.dev>';
const DEFAULT_ALERT_EMAIL = process.env.DEFAULT_ALERT_EMAIL || '';

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Verificación rápida de salud del servidor
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'boutique-dulce-order-email',
    resendConfigured: Boolean(RESEND_API_KEY)
  });
});

// Endpoint de prueba rápido
app.post('/api/prueba-correo', async (req, res) => {
  try {
    const targetEmail = String((req.body && req.body.to) || DEFAULT_ALERT_EMAIL || '').trim();
    if (!targetEmail) {
      return res.status(400).json({
        ok: false,
        error: 'Indica un correo destino en "to" o configura DEFAULT_ALERT_EMAIL.'
      });
    }

    const data = await sendEmailViaResend({
      to: targetEmail,
      subject: '✨ Prueba de aviso de compra - Boutique DULCE',
      text: '¡Listo! Este es un correo de prueba de Boutique DULCE. Si llegó a tu teléfono, las alertas ya funcionan.'
    });

    return res.status(200).json({ ok: true, sentTo: targetEmail, id: data.id || null });
  } catch (err) {
    console.error('Error en /api/prueba-correo:', err);
    return res.status(500).json({ ok: false, error: err.message || 'No se pudo enviar el correo.' });
  }
});

async function sendEmailViaResend({ to, subject, text }) {
  if (!RESEND_API_KEY) {
    throw new Error('Falta configurar RESEND_API_KEY en el entorno del servidor.');
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: Array.isArray(to) ? to : [to],
      subject,
      text
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `Resend respondió con estado ${response.status}`);
  }
  return data;
}

// Endpoint principal llamado desde boutique_atelier.html al confirmar compra
app.post('/api/notificar-compra', async (req, res) => {
  try {
    const {
      orderNumber,
      tutorName,
      tutorEmail,
      clinicEmail,
      deliveryType,
      paymentSummary,
      total,
      items = [],
      emailBodyText = ''
    } = req.body || {};

    if (!orderNumber || !total) {
      return res.status(400).json({ ok: false, error: 'Faltan datos básicos del pedido.' });
    }

    const alertRecipient = (clinicEmail || DEFAULT_ALERT_EMAIL || '').trim();
    const buyerRecipient = (tutorEmail || '').trim();

    if (!alertRecipient && !buyerRecipient) {
      return res.status(400).json({ ok: false, error: 'No se especificó correo de destino.' });
    }

    const formattedItems = Array.isArray(items) && items.length > 0
      ? items.map(i => `• ${i.qty}x ${i.name} (${i.variantLabel}) — $${Number(i.unitPrice * i.qty).toLocaleString('es-MX')} MXN`).join('\n')
      : 'Sin detalle de artículos.';

    const defaultBody = [
      'Nueva compra registrada en Boutique DULCE (Boutique & Atelier)',
      `Orden: #${orderNumber}`,
      `Cliente: ${tutorName || 'Cliente'} (${buyerRecipient || 'sin correo'})`,
      `Entrega: ${deliveryType || 'Boutique'}`,
      `Pago: ${paymentSummary || 'No especificado'}`,
      `Total: $${Number(total).toLocaleString('es-MX')} MXN`,
      '',
      'Artículos:',
      formattedItems
    ].join('\n');

    const bodyToSend = emailBodyText && emailBodyText.trim().length > 0 ? emailBodyText : defaultBody;
    const results = {};

    if (alertRecipient) {
      results.clinicAlert = await sendEmailViaResend({
        to: alertRecipient,
        subject: `🛍️ Nueva Compra #${orderNumber} (${tutorName || 'Cliente'}) - $${Number(total).toLocaleString('es-MX')} MXN`,
        text: bodyToSend
      });
    }

    if (buyerRecipient && buyerRecipient.toLowerCase() !== alertRecipient.toLowerCase()) {
      results.tutorReceipt = await sendEmailViaResend({
        to: buyerRecipient,
        subject: `Confirmación de Pedido #${orderNumber} - Boutique DULCE`,
        text: bodyToSend
      });
    }

    return res.status(200).json({
      ok: true,
      orderNumber,
      sentToClinic: alertRecipient || null,
      sentToTutor: buyerRecipient || null,
      results
    });
  } catch (err) {
    console.error('Error al enviar correo de compra:', err);
    return res.status(500).json({ ok: false, error: err.message || 'Error interno al enviar el correo.' });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor de correos de Boutique DULCE escuchando en http://localhost:${PORT}`);
});
