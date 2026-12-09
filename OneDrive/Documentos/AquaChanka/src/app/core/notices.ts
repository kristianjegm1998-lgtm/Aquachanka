import type { AlertView, StudentView } from './academy.service';
import { dateDmy, whatsappLink } from './utils';

/** Mensaje al apoderado por inasistencias (RF10, RF13). */
export function absenceWhatsapp(alert: AlertView): string | null {
  const student = alert.student;
  const text = alert.tipo === 'TRES_FALTAS_CONSECUTIVAS'
    ? `Hola, le saludamos de la Academia de Natación AquaChanka. ${student.nombre} acumula ${alert.motivo} en su clase de ${student.clase?.label ?? student.nivel}. `
      + 'Recuerde que puede recuperar sus clases dentro del mes vigente. Si necesita ayuda, responda este mensaje.'
    : `Hola, le saludamos de la Academia de Natación AquaChanka. ${student.nombre} lleva ${alert.motivo}. `
      + 'Según el reglamento, si falta más de un mes sin avisar se considera la baja de la mensualidad. ¿Desea continuar con sus clases?';
  return whatsappLink(student.apoderadoTelefono, text);
}

/** Recordatorio de saldo pendiente (RF05, RF13). */
export function debtWhatsapp(student: StudentView): string | null {
  return whatsappLink(student.apoderadoTelefono,
    `Hola, le saludamos de la Academia de Natación AquaChanka. Le recordamos que la mensualidad de ${student.nombre} `
    + `(matrícula ${student.codigo || ''}) tiene un saldo pendiente de S/ ${student.saldo.toFixed(2)}`
    + `${student.fechaLimiteSaldo ? `, con fecha límite el ${dateDmy(student.fechaLimiteSaldo)}` : ''}. Gracias.`);
}

export const PAYMENT_CHIPS: Record<StudentView['chip'], { label: string; css: string }> = {
  PAGADO: { label: 'Pagado', css: 'c-green' },
  ADELANTO: { label: 'Adelanto', css: 'c-amber' },
  PENDIENTE: { label: 'Pendiente', css: 'c-red' },
  VENCE_PRONTO: { label: 'Vence pronto', css: 'c-amber' },
  VENCIDO: { label: 'Vencido', css: 'c-red' },
  SIN_MATRICULA: { label: 'Sin matrícula', css: 'c-gray' },
};
