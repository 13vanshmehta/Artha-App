import { apiClient } from '../services/apiClient';
import { decimalInputToPaiseMinor, paiseMinorToDecimal } from '../utils/money';
import { Account, CreateAccountDto, PaymentInstrument, PaymentMethod } from './types';

export function normalizeAccount(raw: any): Account {
  if (!raw) return raw;

  let balance = typeof raw.balance === 'number' ? raw.balance : 0;
  let currentBalanceMinor = '0';

  if (raw.currentBalanceMinor !== undefined && raw.currentBalanceMinor !== null) {
    currentBalanceMinor = String(raw.currentBalanceMinor);
    balance = paiseMinorToDecimal(raw.currentBalanceMinor);
  } else if (raw.balanceMinor !== undefined && raw.balanceMinor !== null) {
    currentBalanceMinor = String(raw.balanceMinor);
    balance = paiseMinorToDecimal(raw.balanceMinor);
  } else if (raw.balance !== undefined && raw.balance !== null) {
    currentBalanceMinor = decimalInputToPaiseMinor(raw.balance);
  }

  return {
    id: raw.id,
    name: raw.name,
    type: raw.type,
    balance,
    currentBalanceMinor,
    balanceMinor: currentBalanceMinor,
    currency: raw.currency || 'INR',
    isDefault: Boolean(raw.isDefault),
    institution: raw.institution || null,
    openingBalanceMinor:
      raw.openingBalanceMinor != null ? String(raw.openingBalanceMinor) : null,
    openingBalanceLocked: Boolean(raw.openingBalanceLocked),
    paymentMethods: raw.paymentMethods
      ? {
          allowed: Array.isArray(raw.paymentMethods.allowed) ? raw.paymentMethods.allowed : [],
          default: raw.paymentMethods.default ?? null,
          supportsInstruments: Boolean(raw.paymentMethods.supportsInstruments),
        }
      : undefined,
    paymentInstruments: Array.isArray(raw.paymentInstruments)
      ? raw.paymentInstruments.map(normalizePaymentInstrument)
      : [],
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export function normalizePaymentInstrument(raw: any): PaymentInstrument {
  return {
    id: String(raw.id),
    accountId: String(raw.accountId),
    method: raw.method as PaymentMethod,
    label: String(raw.label ?? ''),
    isArchived: Boolean(raw.isArchived),
    createdAt: raw.createdAt,
  };
}

export const accountsApi = {
  async getAccounts(): Promise<Account[]> {
    const res = await apiClient.request<{ accounts: any[] }>('/accounts', {
      method: 'GET',
    });
    const list = res?.accounts ?? [];
    return list.map(normalizeAccount);
  },

  async createAccount(dto: CreateAccountDto): Promise<Account> {
    const initialBalanceMinor =
      dto.initialBalanceMinor ||
      (dto.initialBalance !== undefined
        ? decimalInputToPaiseMinor(dto.initialBalance)
        : undefined);

    const body: Record<string, unknown> = {
      name: dto.name.trim(),
      type: dto.type,
      currency: dto.currency || 'INR',
      ...(dto.institution !== undefined ? { institution: dto.institution?.trim() || null } : {}),
      ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
      ...(initialBalanceMinor !== undefined
        ? {
            openingBalanceMinor: initialBalanceMinor,
          }
        : {}),
    };

    const res = await apiClient.request<{ account: any }>('/accounts', {
      method: 'POST',
      body,
    });
    return normalizeAccount(res.account);
  },

  async updateAccount(
    id: string,
    dto: Partial<CreateAccountDto>,
  ): Promise<Account> {
    const initialBalanceMinor =
      dto.initialBalanceMinor ||
      (dto.initialBalance !== undefined
        ? decimalInputToPaiseMinor(dto.initialBalance)
        : undefined);

    const body: Record<string, unknown> = {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.type !== undefined ? { type: dto.type } : {}),
      ...(dto.institution !== undefined ? { institution: dto.institution?.trim() || null } : {}),
      ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
      ...(initialBalanceMinor !== undefined
        ? { openingBalanceMinor: initialBalanceMinor }
        : {}),
    };

    const res = await apiClient.request<{ account: any }>(`/accounts/${id}`, {
      method: 'PATCH',
      body,
    });
    return normalizeAccount(res.account);
  },

  async archiveAccount(id: string): Promise<void> {
    await apiClient.request(`/accounts/${id}`, {
      method: 'DELETE',
    });
  },

  async getPaymentInstruments(accountId: string): Promise<PaymentInstrument[]> {
    const res = await apiClient.request<{ paymentInstruments?: any[] }>(
      `/accounts/${encodeURIComponent(accountId)}/payment-instruments`,
      { method: 'GET' },
    );
    return (res?.paymentInstruments ?? []).map(normalizePaymentInstrument);
  },

  async createPaymentInstrument(
    accountId: string,
    payload: { method: PaymentMethod; label: string },
  ): Promise<PaymentInstrument> {
    const res = await apiClient.request<{ paymentInstrument: any }>(
      `/accounts/${encodeURIComponent(accountId)}/payment-instruments`,
      { method: 'POST', body: { method: payload.method, label: payload.label.trim() } },
    );
    return normalizePaymentInstrument(res.paymentInstrument);
  },

  async updatePaymentInstrument(
    accountId: string,
    instrumentId: string,
    payload: Partial<{ method: PaymentMethod; label: string }>,
  ): Promise<PaymentInstrument> {
    const res = await apiClient.request<{ paymentInstrument: any }>(
      `/accounts/${encodeURIComponent(accountId)}/payment-instruments/${encodeURIComponent(instrumentId)}`,
      { method: 'PATCH', body: payload },
    );
    return normalizePaymentInstrument(res.paymentInstrument);
  },

  async archivePaymentInstrument(accountId: string, instrumentId: string): Promise<void> {
    await apiClient.request(
      `/accounts/${encodeURIComponent(accountId)}/payment-instruments/${encodeURIComponent(instrumentId)}`,
      { method: 'DELETE' },
    );
  },
};
