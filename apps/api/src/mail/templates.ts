import type { EmailType } from '@bjj/shared';

/**
 * E-mail text. The one place the API writes user-facing words (the rule "the API never sends
 * user-facing text" is about HTTP responses, which the web translates; a mail has no client to
 * translate it). Spanish, signed with the gym's own name; nothing promotional.
 */
export type Mail = { subject: string; text: string };

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function render(type: EmailType, gym: string, data: Record<string, string>): Mail {
  const hi = data.name ? `Hola, ${data.name}:` : 'Hola:';
  const bye = `\n\n— ${gym}`;
  switch (type) {
    case 'access':
      return {
        subject: `Tu acceso a ${gym}`,
        text: `${hi}\n\nYa tienes acceso a la app de ${gym}. Abre este enlace para poner tu contraseña (caduca en 72 horas):\n\n${data.url}\n\nSi no esperabas este correo, puedes ignorarlo.${bye}`,
      };
    case 'password_reset':
      return {
        subject: `Recupera tu contraseña de ${gym}`,
        text: `${hi}\n\nHemos recibido una petición para cambiar tu contraseña. Abre este enlace para elegir una nueva (caduca en 72 horas):\n\n${data.url}\n\nSi no lo has pedido tú, ignora este correo: tu contraseña no cambia.${bye}`,
      };
    case 'payment_reminder':
      return {
        subject: `Tu cuota vence el ${data.date}`,
        text: `${hi}\n\nTe recordamos que la cuota${data.forName ? ` de ${data.forName}` : ''} vence el ${data.date}. Puedes pagar en recepción o avisar del pago desde la app.${bye}`,
      };
    case 'payment_overdue':
      return {
        subject: `Tu cuota está pendiente desde el ${data.date}`,
        text: `${hi}\n\nLa cuota${data.forName ? ` de ${data.forName}` : ''} venció el ${data.date} y aún no consta como pagada. Si ya la has pagado, avísanos desde la app o en recepción.${bye}`,
      };
    case 'report_decision':
      return data.approved === 'true'
        ? {
            subject: 'Pago confirmado',
            text: `${hi}\n\nHemos confirmado tu pago de ${data.amount}. ¡Gracias!${bye}`,
          }
        : {
            subject: 'No hemos podido confirmar tu pago',
            text: `${hi}\n\nNo hemos podido confirmar tu aviso de pago de ${data.amount}. Motivo: ${data.reason}. Pasa por recepción si tienes dudas.${bye}`,
          };
    case 'we_miss_you':
      return {
        subject: `Te echamos de menos en ${gym}`,
        text: `${hi}\n\nHace un tiempo que no te vemos por el tatami. Si necesitas cambiar de horario o de plan, escríbenos o pásate por recepción. ¡Te esperamos!${bye}`,
      };
  }
}

/** Plain text as minimal HTML (links clickable, nothing else). */
export function toHtml(text: string): string {
  return `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5">${esc(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')
    .replace(/\n/g, '<br>')}</div>`;
}
