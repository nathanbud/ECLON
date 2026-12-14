/**
 * What the sign-in screen says about the cooperative and the system: its name, the acronym, an optional logo and one line naming the system. Change the words here; the screen follows.
 * `coop` is the line shown under the name on the sign-in screen while no name or tagline is saved in Settings > Organization > Sign-in screen and branding. To show the cooperative's own logo, put the file in `public/` (for example `public/logo.svg`) and set `logoUrl: '/logo.svg'`;
 * until then the Coop Platform mark is shown.
 */
export const brand = {
  product: 'Coop Platform',
  coop: 'All is Well',
  logoUrl: null as string | null,
  system: 'Enterprise Cooperative Information System',
  developer: 'NSK Tech',
}
