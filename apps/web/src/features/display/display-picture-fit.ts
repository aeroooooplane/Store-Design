import { createContext } from 'react'
/** The image viewport can reveal cropped labels without changing saved coordinates. */
export const DisplayPictureFit = createContext<'cover' | 'contain'>('cover')
