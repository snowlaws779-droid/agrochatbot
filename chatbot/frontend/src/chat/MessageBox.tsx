import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function MessageBox({ started, suggestion, isReplying, onSend }: {
  started: boolean; suggestion: string; isReplying: boolean; onSend: (text: string) => void
}) {
  const [text, setText] = useState('')
  const [dismissed, dismiss] = useState('')
  const show = !!suggestion && !text && !isReplying && dismissed !== suggestion
  const canSend = text.trim() !== '' && !isReplying

  function send(event: FormEvent | KeyboardEvent) {
    event.preventDefault()
    if (!canSend) return
    onSend(text.trim())
    setText('')
    dismiss('')
  }

  function sendOnEnter(event: KeyboardEvent) {
    const isWritingWord = event.nativeEvent.isComposing
    if (show && event.key === 'Escape') dismiss(suggestion)
    if (show && event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !isWritingWord && !event.repeat) {
      event.preventDefault()
      onSend(suggestion)
    }
    if (event.key === 'Enter' && !event.shiftKey && !isWritingWord) send(event)
  }

  return (
    <form
      onSubmit={send}
      className="flex flex-wrap items-end gap-2 rounded-2xl border border-input bg-card p-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20"
    >
      {show && <button id="prompt-tip" type="button" onClick={() => onSend(suggestion)}
        className="flex w-full items-center justify-between gap-2 rounded-lg bg-secondary/60 px-3 py-2 text-left text-sm text-primary hover:bg-secondary">
        <span>{suggestion}</span>
        <span className="shrink-0 text-xs"><kbd className="rounded border bg-card px-1">Tab</kbd> to send</span>
      </button>}
      <textarea
        maxLength={2000}
        aria-label="Your message"
        aria-describedby={show ? 'prompt-tip' : undefined}
        placeholder={started ? 'Type a response' : 'Type a response or ask a question'}
        rows={1}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={sendOnEnter}
        className="field-sizing-content max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 focus-visible:outline-2 focus-visible:outline-ring rounded-lg placeholder:text-muted-foreground"
      />
      <Button type="submit" size="icon" className="size-10 rounded-xl" aria-label="Send" disabled={!canSend}>
        <ArrowUp className="size-5" aria-hidden="true" />
      </Button>
    </form>
  )
}
