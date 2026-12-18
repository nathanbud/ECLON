/** Whether a CDA code may be given to an account of a type: the code's first digit is its CDA group (the server checks the same, CdaRules.fits). */
export function cdaFits(code: string, type: number): boolean {
  switch (code.charAt(0)) {
    case '1': return type === 1
    case '2': return type === 2
    case '3': return type === 3
    case '4': return type === 4
    case '5': case '6': case '7': case '9': return type === 5
    case '8': return type === 4 || type === 5 || type === 6
    default: return false
  }
}
