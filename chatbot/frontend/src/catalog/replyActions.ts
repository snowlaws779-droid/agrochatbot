import { createContext, useContext } from 'react'

/** Sends a message for the user. Undefined when the reply is no longer the latest one. */
export type SendReply = ((text: string) => void) | undefined

export const ReplyActionsContext = createContext<SendReply>(undefined)

export function useSendReply(): SendReply {
  return useContext(ReplyActionsContext)
}
