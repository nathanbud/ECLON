import { getJson, send } from './http'

// ---- Product roles (Settings > Products): which of the cooperative's own account types the system posts to by itself ----------------
export interface ProductRoleChoice { code: number; name: string; disabled: boolean }
/**
 * vouchersPayable: the type (class 29) chosen, null when none; choices: the class 29 types, the class named payableClassName (Misc. Liability); otherPayables:
 * types of class 26 (otherClassName, Accts Payable), which vouchers are never posted to, so one added there by mistake can be pointed out.
 */
export interface ProductRoles {
  vouchersPayable: number | null; choices: ProductRoleChoice[]; payableClassName: string; otherPayables: ProductRoleChoice[]; otherClassName: string
}
export const getProductRoles = () => getJson<ProductRoles>('/api/admin/product-roles')
export const setProductRoles = (vouchersPayable: number, reason: string) => send<ProductRoles>('PUT', '/api/admin/product-roles', { vouchersPayable, reason })
