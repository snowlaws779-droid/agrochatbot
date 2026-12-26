import { useEffect, useRef, type Ref } from 'react'
import { Reply } from '@/catalog/Reply'
import { ReplyActionsContext } from '@/catalog/replyActions'
import { MessageBox } from './MessageBox'
import { starters, suggest } from './suggest'
import { demo, type Chat } from './useChats'
import { useLiveForecasts, type LiveForecasts } from '@/weather/useLiveForecasts'
import { WeatherUpdate } from '@/weather/WeatherUpdate'

type ChatScreenProps = { chat?: Chat; isReplying: boolean; onSend: (text: string) => void }

export function ChatScreen({ chat, suggestions, exhausted, isReplying, onSend }: ChatScreenProps & { suggestions: boolean; exhausted: boolean }) {
  const latest = chat?.messages.findLast(m => m.forecasts && Object.keys(m.forecasts).length)
  const live = useLiveForecasts(demo ? undefined : latest?.forecasts)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {chat ? (
        <Conversation key={chat.id} chat={chat} live={live} latest={latest?.forecasts} isReplying={isReplying} exhausted={exhausted} onSend={onSend} />
      ) : (
        <Welcome onSend={onSend} disabled={isReplying || exhausted} />
      )}
      <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 sm:px-6">
        {exhausted && <p role="status" className="mb-2 text-sm">Daily limit reached. You can send again at midnight IST.</p>}
        <MessageBox key={chat?.id ?? 'new'} started={!!chat}
          suggestion={suggestions ? suggest(chat) : ''}
          isReplying={isReplying || exhausted || !!chat?.messages.at(-1)?.conflict} onSend={onSend} />
        {demo && (
          <p className="mt-2 text-center text-sm text-muted-foreground">Offline demo with fictional weather.</p>
        )}
      </div>
    </div>
  )
}

function Welcome({ onSend, disabled }: { onSend: (text: string) => void; disabled: boolean }) {
  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="welcome m-auto w-full max-w-3xl shrink-0 px-4 py-6 sm:px-6">
        <h1 className="max-w-[18ch] text-balance text-[2.375rem] font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-[3.375rem]">
          What are you planning?
        </h1>
        <p className="mt-4 max-w-[52ch] text-lg text-muted-foreground sm:text-xl">
          Check the weather in Bangalore, Hyderabad and Delhi, and plan exports, transport and crews around it.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {starters.map(question => (
            <button key={question} type="button" disabled={disabled} onClick={() => onSend(question)}
              className="rounded-2xl border border-border px-4 py-2.5 text-left text-[0.9375rem] text-balance hover:bg-accent disabled:opacity-50 sm:text-base">
              {question}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const SPACE_ABOVE_QUESTION_PX = 24

function Conversation({ chat: { messages }, isReplying, exhausted, onSend, live, latest }: Required<ChatScreenProps> & {
  exhausted: boolean; live: LiveForecasts; latest: Chat['messages'][number]['forecasts']
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const lastQuestion = useRef<HTMLParagraphElement>(null)
  const isFollowing = useRef(true)
  const stopFollowing = () => {
    isFollowing.current = false
  }

  useEffect(() => {
    isFollowing.current = true
  }, [messages.length])

  // Follow the reply as it grows, but stop once the question reaches the top, so a long
  // reply can be read from its beginning.
  useEffect(() => {
    if (!isFollowing.current || !scroller.current || !lastQuestion.current) return
    const bottom = scroller.current.scrollHeight - scroller.current.clientHeight
    scroller.current.scrollTop = Math.min(bottom, lastQuestion.current.offsetTop - SPACE_ABOVE_QUESTION_PX)
  }, [messages])

  return (
    <div ref={scroller} onWheel={stopFollowing} onTouchMove={stopFollowing} className="relative flex-1 overflow-y-auto">
      <div role="log" aria-busy={isReplying} className="mx-auto w-full max-w-3xl space-y-8 px-4 py-8 sm:px-6">
        {messages.map((message, index) => {
          if (message.author === 'user') return <UserMessage key={index} ref={lastQuestion} text={message.text} />
          if (message.failed) return <p role="alert" key={index}>{message.text}</p>
          if (!message.text) return <p role="status" key={index}>Preparing reply…</p>
          const canAnswer = index === messages.length - 1 && !isReplying && !exhausted
          return (
            <ReplyActionsContext key={index} value={canAnswer ? onSend : undefined}>
              {message.notice && <p role="status" className="mb-3 text-sm text-muted-foreground">{message.notice}</p>}
              <Reply source={message.text} forecasts={demo ? undefined : message.forecasts ?? {}} />
              {!demo && latest && message.forecasts === latest && <WeatherUpdate original={latest} live={live} />}
              {message.reference && (
                <aside className="mt-4 space-y-2 rounded-xl border bg-card p-4 text-sm leading-relaxed">
                  <h3 className="font-semibold">{({
                    produce: 'Postharvest guidance', bulletin: 'IMD bulletin',
                    missing: 'Guidance unavailable', referral: 'Check the latest bulletin',
                  })[message.reference.kind]}</h3>
                  <p>{message.reference.text}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                    {message.reference.urls?.filter(url => url.startsWith('https://')).map(url =>
                      <a className="font-medium text-primary underline underline-offset-2" target="_blank"
                        rel="noreferrer" href={url} key={url}>{url.split('/')[2]}</a>)}
                    {message.reference.checked && <span>Checked {message.reference.checked.slice(0, 16).replace('T', ' ')} IST</span>}
                  </div>
                </aside>
              )}
            </ReplyActionsContext>
          )
        })}
      </div>
    </div>
  )
}

function UserMessage({ text, ref }: { text: string; ref: Ref<HTMLParagraphElement> }) {
  return (
    <p
      ref={ref}
      className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-primary-foreground"
    >
      {text}
    </p>
  )
}
