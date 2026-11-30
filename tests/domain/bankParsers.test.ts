import { describe, expect, it } from 'vitest';
import {
  buildGmailSenderQuery,
  extractEmailAddressFromHeader,
  parseBankNotificationEmail,
} from '../../src/domain/bankParsers';
import type { BankCatalogEntry } from '../../src/domain/types';

const TS = '2026-03-01T10:00:00-06:00';

// ============================================================================
// Seis textos de muestra (4 de transacciones/retiros + 2 de estados de cuenta)
// Sin nombres reales
// ============================================================================

export const SAMPLE_CUSCATLAN_PURCHASE_TITULAR = `
Estimado cliente,
Le notificamos que se realizó una compra con su tarjeta titular de Banco CUSCATLAN
XXXXXXXX1234
por USD 24.50 en SUPER SELECTOS SAN SALVADOR
el día 2026-03-14 18:45.
`;

export const SAMPLE_CUSCATLAN_PURCHASE_ADICIONAL = `
Notificación de operación:
compra con su tarjeta adicional de Banco CUSCATLAN   XXXX5678
por USD 1,234.50 en TIENDA DEPARTAMENTAL CENTRO
el dia 2026-03-15 09:12.
`;

export const SAMPLE_CUSCATLAN_STATEMENT = `
Banco CUSCATLAN - Aviso de estado de cuenta
Tarjeta Nº. 4532********1234
Fecha de corte: 10/03/2026
Última fecha de pago: 02/04/2026
Pago mínimo: $45.20
Pago de contado: $1,250.75

[Banner] Solicita tu Tarjeta Adicional | Activa Pagos Automáticos | Ver Tasas y Comisiones
`;

export const SAMPLE_BAC_PURCHASE_APPROVED = `
Hola cliente,
Notificación de compra con tu tarjeta VISA terminada en 4321
Detalle de la transacción:
Comercio
Monto
CAFETERIA CENTRAL
18.75
Fecha y hora
2026/03/14-14:22:10
Número de autorización 000000
Tipo de la compra
Estado
Compra presencial
Aprobada
`;

export const SAMPLE_BAC_PURCHASE_ADICIONAL = `
Notificación de compra con tu tarjeta adicional Mastercard terminada en 8765
Comercio   Monto
FARMACIA NORTE   1,050.00
Fecha y hora
2026/03/15-08:05:00
Referencia 112233
Tipo de la compra
Estado
Compra en línea
Aprobada
`;

export const SAMPLE_BAC_PURCHASE_REJECTED = `
Notificación de compra con tu tarjeta VISA terminada en 4321
Comercio   Monto
TIENDA EN LINEA   99.00
Fecha y hora
2026/03/15-10:00:00
Tipo de la compra
Estado
Compra en línea
Rechazada
`;

export const SAMPLE_BAC_CARDLESS_WITHDRAWAL = `
Estimado cliente,
Confirmación de retiro sin tarjeta
Monto: 60.00 USD
Fecha y hora en que se retiró el dinero: 16/03/2026 11:30:45
Lugar donde se retiró el dinero: ATM CENTRO COMERCIAL GALERIAS
Muchas gracias por utilizar nuestros servicios.
`;

export const SAMPLE_BAC_STATEMENT = `
Estado de cuenta disponible
Tipo de cuenta
4532-12XX-XXXX-4321
Fecha de corte
12-03-2026
Fecha de vencimiento
04-04-2026
Pago mínimo dólares $ 32.50
Pago de contado dólares $ 840.25
`;

describe('bankParsers - utilidades de catálogo y remitentes', () => {
  it('devuelve null cuando no hay remitentes habilitados en el catálogo', () => {
    expect(buildGmailSenderQuery([])).toBeNull();

    const disabled: BankCatalogEntry[] = [
      {
        id: 'cuscatlan',
        name: 'Cuscatlán',
        senders: ['notificaciones@bancocuscatlan.com'],
        enabled: false,
        createdAt: TS,
        updatedAt: TS,
      },
    ];
    expect(buildGmailSenderQuery(disabled)).toBeNull();
  });

  it('construye consulta filtrada estrictamente por los remitentes habilitados', () => {
    const catalog: BankCatalogEntry[] = [
      {
        id: 'cuscatlan',
        name: 'Cuscatlán',
        senders: ['notificaciones@bancocuscatlan.com', 'BancoCuscatlan@bancocuscatlan.com'],
        enabled: true,
        createdAt: TS,
        updatedAt: TS,
      },
      {
        id: 'bac',
        name: 'BAC',
        senders: ['info@baccredomatic.com', 'alerta@baccredomatic.com'],
        enabled: false,
        createdAt: TS,
        updatedAt: TS,
      },
    ];
    const query = buildGmailSenderQuery(catalog, 30);
    expect(query).toBe('(from:@bancocuscatlan.com) newer_than:30d');
  });

  it('extrae dirección de correo normalizada desde encabezado From', () => {
    expect(
      extractEmailAddressFromHeader('Banco CUSCATLAN <Notificaciones@BancoCuscatlan.com>'),
    ).toBe('notificaciones@bancocuscatlan.com');
  });
});

describe('bankParsers - 6 muestras reales de Cuscatlán y BAC', () => {
  it('1. Cuscatlán compra (titular y adicional)', () => {
    const resTitular = parseBankNotificationEmail({
      bankId: 'cuscatlan',
      bankName: 'Cuscatlán',
      fromAddress: 'notificaciones@bancocuscatlan.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_CUSCATLAN_PURCHASE_TITULAR,
    });
    expect(resTitular.ok).toBe(true);
    if (resTitular.ok && resTitular.kind === 'transaction') {
      expect(resTitular.bankName).toBe('Cuscatlán');
      expect(resTitular.last4).toBe('1234');
      expect(resTitular.cardHolder).toBe('propia');
      expect(resTitular.currency).toBe('USD');
      expect(resTitular.amountCents).toBe(2_450);
      expect(resTitular.merchant).toBe('SUPER SELECTOS SAN SALVADOR');
      expect(resTitular.occurredAt).toBe('2026-03-14T18:45:00-06:00');
      expect(resTitular.isCardless).toBe(false);
      expect(resTitular.type).toBe('compra');
    }

    const resAdic = parseBankNotificationEmail({
      bankId: 'cuscatlan',
      bankName: 'Cuscatlán',
      fromAddress: 'notificaciones@bancocuscatlan.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_CUSCATLAN_PURCHASE_ADICIONAL,
    });
    expect(resAdic.ok).toBe(true);
    if (resAdic.ok && resAdic.kind === 'transaction') {
      expect(resAdic.last4).toBe('5678');
      expect(resAdic.cardHolder).toBe('adicional');
      expect(resAdic.amountCents).toBe(123_450);
      expect(resAdic.merchant).toBe('TIENDA DEPARTAMENTAL CENTRO');
      expect(resAdic.occurredAt).toBe('2026-03-15T09:12:00-06:00');
    }
  });

  it('2. Cuscatlán estado de cuenta (ignora banners promocionales como Tarjeta Adicional)', () => {
    const res = parseBankNotificationEmail({
      bankId: 'cuscatlan',
      bankName: 'Cuscatlán',
      fromAddress: 'BancoCuscatlan@bancocuscatlan.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_CUSCATLAN_STATEMENT,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.kind).toBe('statement');
    }
    if (res.ok && res.kind === 'statement') {
      expect(res.bankName).toBe('Cuscatlán');
      expect(res.last4).toBe('1234');
      expect(res.statementDate).toBe('2026-03-10');
      expect(res.paymentDueDate).toBe('2026-04-02');
      expect(res.minimumPaymentCents).toBe(4_520);
      expect(res.balanceCents).toBe(125_075);
    }
  });

  it('3. BAC compra aprobada (titular y adicional) y 4. BAC compra rechazada ignorada por estado', () => {
    const resApproved = parseBankNotificationEmail({
      bankId: 'bac',
      bankName: 'BAC',
      fromAddress: 'info@baccredomatic.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_BAC_PURCHASE_APPROVED,
    });
    expect(resApproved.ok).toBe(true);
    if (resApproved.ok && resApproved.kind === 'transaction') {
      expect(resApproved.bankName).toBe('BAC');
      expect(resApproved.cardBrand).toBe('VISA');
      expect(resApproved.last4).toBe('4321');
      expect(resApproved.cardHolder).toBe('propia');
      expect(resApproved.merchant).toBe('CAFETERIA CENTRAL');
      expect(resApproved.amountCents).toBe(1_875);
      expect(resApproved.currency).toBe('USD');
      expect(resApproved.occurredAt).toBe('2026-03-14T14:22:10-06:00');
      expect(resApproved.purchaseType).toBe('Compra presencial');
    }

    const resAdic = parseBankNotificationEmail({
      bankId: 'bac',
      bankName: 'BAC',
      fromAddress: 'info@baccredomatic.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_BAC_PURCHASE_ADICIONAL,
    });
    expect(resAdic.ok).toBe(true);
    if (resAdic.ok && resAdic.kind === 'transaction') {
      expect(resAdic.cardBrand).toBe('MASTERCARD');
      expect(resAdic.last4).toBe('8765');
      expect(resAdic.cardHolder).toBe('adicional');
      expect(resAdic.amountCents).toBe(105_000);
      expect(resAdic.merchant).toBe('FARMACIA NORTE');
      expect(resAdic.occurredAt).toBe('2026-03-15T08:05:00-06:00');
    }

    const resRejected = parseBankNotificationEmail({
      bankId: 'bac',
      bankName: 'BAC',
      fromAddress: 'info@baccredomatic.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_BAC_PURCHASE_REJECTED,
    });
    expect(resRejected.ok).toBe(true);
    if (resRejected.ok) {
      expect(resRejected.kind).toBe('ignored_status');
      if (resRejected.kind === 'ignored_status') {
        expect(resRejected.estado).toBe('Rechazada');
      }
    }
  });

  it('5. BAC retiro sin tarjeta (retiro en efectivo sin tarjeta asignada)', () => {
    const res = parseBankNotificationEmail({
      bankId: 'bac',
      bankName: 'BAC',
      fromAddress: 'alerta@baccredomatic.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_BAC_CARDLESS_WITHDRAWAL,
    });
    expect(res.ok).toBe(true);
    if (res.ok && res.kind === 'transaction') {
      expect(res.isCardless).toBe(true);
      expect(res.type).toBe('retiro');
      expect(res.last4).toBeNull();
      expect(res.cardHolder).toBeNull();
      expect(res.amountCents).toBe(6_000);
      expect(res.currency).toBe('USD');
      expect(res.occurredAt).toBe('2026-03-16T11:30:45-06:00');
      expect(res.merchant).toBe('ATM CENTRO COMERCIAL GALERIAS');
    }
  });

  it('6. BAC estado de cuenta (fechas DD-MM-AAAA, pago mínimo y saldo de contado)', () => {
    const res = parseBankNotificationEmail({
      bankId: 'bac',
      bankName: 'BAC',
      fromAddress: 'estados@baccredomatic.com',
      receivedAtIso: TS,
      plainBody: SAMPLE_BAC_STATEMENT,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.kind).toBe('statement');
    }
    if (res.ok && res.kind === 'statement') {
      expect(res.bankName).toBe('BAC');
      expect(res.last4).toBe('4321');
      expect(res.statementDate).toBe('2026-03-12');
      expect(res.paymentDueDate).toBe('2026-04-04');
      expect(res.minimumPaymentCents).toBe(3_250);
      expect(res.balanceCents).toBe(84_025);
    }
  });

  it('devuelve ok=false si un correo de un remitente del catálogo no coincide con ningún patrón', () => {
    const res = parseBankNotificationEmail({
      bankId: 'cuscatlan',
      bankName: 'Cuscatlán',
      fromAddress: 'notificaciones@bancocuscatlan.com',
      receivedAtIso: TS,
      plainBody: 'Mensaje informativo general sin datos de compra',
    });
    expect(res.ok).toBe(false);
  });
});
