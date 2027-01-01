// ÅRL 2 kap. 7 § and 8 kap. 3 §. These are the supported capacities for
// Swedish limited companies. The role list alone cannot verify the register
// or prove that every required person has signed.
export const certificateRoles = ['Styrelseledamot', 'Styrelseordförande', 'VD', 'Verkställande direktör'] as const
export const annualSignerRoles = [...certificateRoles, 'Styrelseledamot och VD', 'Styrelseordförande och VD'] as const

function canonicalRole<T extends string>(role: string | null | undefined, choices: readonly T[]) {
  const name = role?.trim().toLowerCase()
  return choices.find(value => value.toLowerCase() === name)
}

export function certificateRole(role: string | null | undefined) {
  return canonicalRole(role, certificateRoles)
}

export function signerRoles(signers: readonly { role: string | null }[]) {
  const roles = signers.map(s => canonicalRole(s.role, annualSignerRoles))
  return {
    valid: roles.every(Boolean) && roles.some(role => role?.startsWith('Styrelse')),
    hasCEO: roles.some(role => role === 'Verkställande direktör' || role?.endsWith('VD')),
  }
}

export const invalidSignerRoles = 'Ange samtliga styrelseledamöter och eventuell VD med rätt roll. Minst en styrelseledamot måste underteckna årsredovisningen (ÅRL 2 kap. 7 §).'
export const invalidCertificateRole = 'En styrelseledamot eller VD ska underteckna fastställelseintyget (ÅRL 8 kap. 3 §).'
