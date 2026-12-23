import { apiClient } from '../services/apiClient';
import {
  SmartSettleAuditView,
  SmartSettlePlanView,
  SmartSettlePreviewRequest,
  SmartSettleRecordPaymentDto,
  SmartSettleSimulationView,
} from './smartSettleTypes';

export const smartSettleApi = {
  preview: async (payload: SmartSettlePreviewRequest): Promise<SmartSettlePlanView> => {
    const res = await apiClient.request<{ preview: SmartSettlePlanView }>('/smart-settle/preview', {
      method: 'POST',
      body: payload,
    });
    return res.preview;
  },

  simulate: async (
    payload: SmartSettlePreviewRequest & {
      hypotheticalPayments: Array<{ edgeId: string; amountMinor: string }>;
    },
  ): Promise<SmartSettleSimulationView> => {
    const res = await apiClient.request<{ simulation: SmartSettleSimulationView }>(
      '/smart-settle/simulate',
      { method: 'POST', body: payload },
    );
    return res.simulation;
  },

  createPlan: async (
    payload: SmartSettlePreviewRequest & { clientRequestId: string },
  ): Promise<SmartSettlePlanView> => {
    const res = await apiClient.request<{ plan: SmartSettlePlanView }>('/smart-settle/plans', {
      method: 'POST',
      body: payload,
    });
    return res.plan;
  },

  activePlans: () => apiClient.request<{
    plans: Pick<SmartSettlePlanView, 'id' | 'scopeLabel' | 'currency' | 'status' | 'updatedAt'>[];
  }>('/smart-settle/plans'),

  getPlan: async (planId: string): Promise<SmartSettlePlanView> => {
    const res = await apiClient.request<{ plan: SmartSettlePlanView }>(
      `/smart-settle/plans/${encodeURIComponent(planId)}`,
      { method: 'GET' },
    );
    return res.plan;
  },

  authorizePlan: async (
    planId: string,
    approve: boolean,
    comment?: string,
  ): Promise<SmartSettlePlanView> => {
    const res = await apiClient.request<{ plan: SmartSettlePlanView }>(
      `/smart-settle/plans/${encodeURIComponent(planId)}/authorize`,
      { method: 'POST', body: { approve, comment } },
    );
    return res.plan;
  },

  cancelPlan: async (planId: string, reason?: string): Promise<SmartSettlePlanView> => {
    const res = await apiClient.request<{ plan: SmartSettlePlanView }>(
      `/smart-settle/plans/${encodeURIComponent(planId)}/cancel`,
      { method: 'POST', body: { reason } },
    );
    return res.plan;
  },

  recordPayment: async (
    planId: string,
    dto: SmartSettleRecordPaymentDto,
  ): Promise<{ plan: SmartSettlePlanView; settlementId: string }> => {
    return apiClient.request<{ plan: SmartSettlePlanView; settlementId: string }>(
      `/smart-settle/plans/${encodeURIComponent(planId)}/payments`,
      { method: 'POST', body: dto },
    );
  },

  confirmPayment: async (
    planId: string,
    settlementId: string,
    confirmed: boolean,
    reason?: string,
  ): Promise<SmartSettlePlanView> => {
    const res = await apiClient.request<{ plan: SmartSettlePlanView }>(
      `/smart-settle/plans/${encodeURIComponent(planId)}/payments/${encodeURIComponent(settlementId)}/confirm`,
      { method: 'POST', body: { confirmed, reason } },
    );
    return res.plan;
  },

  applyNetting: async (planId: string): Promise<SmartSettlePlanView> => {
    const res = await apiClient.request<{ plan: SmartSettlePlanView }>(
      `/smart-settle/plans/${encodeURIComponent(planId)}/netting/apply`,
      { method: 'POST', body: {} },
    );
    return res.plan;
  },

  getAudit: async (planId: string): Promise<SmartSettleAuditView> => {
    const res = await apiClient.request<{ audit: SmartSettleAuditView }>(
      `/smart-settle/plans/${encodeURIComponent(planId)}/audit`,
      { method: 'GET' },
    );
    return res.audit;
  },
};
