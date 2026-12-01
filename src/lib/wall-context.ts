import { createContext, useContext } from 'react'

/** True when a tool is rendered inside the borderless screensaver host. */
export const WallContext = createContext(false)

export function useInWallpaper(): boolean {
  return useContext(WallContext)
}
