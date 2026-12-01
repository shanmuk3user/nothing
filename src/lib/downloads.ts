/**
 * Where the Windows downloads live.
 *
 * The web app never calls a backend, so these are plain static paths. Two
 * layouts work without a build step:
 *   - served site        → ./downloads/nullbox-setup.exe   (copied by the
 *                          download-prep script or a CI upload)
 *   - GitHub release     → the same file names under /releases/latest/download
 *
 * `VITE_DOWNLOAD_BASE` overrides both if you host the binaries somewhere else.
 */
const base = (import.meta.env.VITE_DOWNLOAD_BASE as string | undefined) ?? './downloads'

export const WINDOWS_SETUP_URL = `${base}/nullbox-setup.exe`
export const WINDOWS_APP_URL = `${base}/nullbox.exe`

/** True in the single-file build, where sibling downloads cannot exist. */
export function downloadsAreBesideThePage(): boolean {
  return typeof window !== 'undefined' && window.location.protocol !== 'file:'
}
