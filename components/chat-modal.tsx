'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, type ProxMessage, type ProxUser } from '@/lib/supabase';
import { Send, X, ArrowLeft } from 'lucide-react';

type ChatModalProps = {
  user: ProxUser | null;
  sessionId: string;
  onClose: () => void;
};

export function ChatModal({ user, sessionId, onClose }: ChatModalProps) {
  const [messages, setMessages] = useState<ProxMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const otherId = user?.id;

  const fetchMessages = useCallback(async () => {
    if (!otherId) return;
    const { data } = await supabase
      .from('prox_messages')
      .select('*')
      .or(
        `and(sender_id.eq.${sessionId},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${sessionId})`
      )
      .order('created_at', { ascending: true });
    if (data) setMessages(data as ProxMessage[]);
  }, [otherId, sessionId]);

  useEffect(() => {
    if (!otherId) return;
    fetchMessages();

    const channel = supabase
      .channel(`chat_${sessionId}_${otherId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'prox_messages' },
        (payload) => {
          const msg = payload.new as ProxMessage;
          const isRelevant =
            (msg.sender_id === sessionId && msg.recipient_id === otherId) ||
            (msg.sender_id === otherId && msg.recipient_id === sessionId);
          if (isRelevant) {
            setMessages((prev) =>
              prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [otherId, sessionId, fetchMessages]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = useCallback(async () => {
    const content = input.trim();
    if (!content || !otherId || sending) return;
    setSending(true);
    setInput('');

    const { data } = await supabase
      .from('prox_messages')
      .insert({
        sender_id: sessionId,
        recipient_id: otherId,
        content,
      })
      .select('*')
      .single();

    if (data) {
      setMessages((prev) => [...prev, data as ProxMessage]);
    }
    setSending(false);
    inputRef.current?.focus();
  }, [input, otherId, sessionId, sending]);

  if (!user) return null;

  const initials = user.name.trim().slice(0, 2).toUpperCase();

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-xl safe-top safe-bottom safe-left safe-right">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-border/50 px-4 py-3">
        <button
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-secondary/50 transition-colors active:scale-90"
        >
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>

        <div className="relative">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-full border-2"
            style={{
              backgroundColor: 'hsl(165, 85%, 45%)',
              borderColor: 'rgba(255,255,255,0.2)',
            }}
          >
            <span className="text-xs font-bold text-white">{initials}</span>
          </div>
          <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background bg-primary" />
        </div>

        <div className="flex flex-col">
          <span className="text-sm font-semibold text-foreground">{user.name}</span>
          <span className="text-[11px] text-primary">Active now</span>
        </div>

        <button
          onClick={onClose}
          className="ml-auto flex h-9 w-9 items-center justify-center rounded-full hover:bg-secondary/50 transition-colors active:scale-90"
        >
          <X className="h-5 w-5 text-muted-foreground" />
        </button>
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-2"
        data-selectable="true"
      >
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div
              className="mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2"
              style={{
                backgroundColor: 'hsl(165, 85%, 45%)',
                borderColor: 'rgba(255,255,255,0.2)',
              }}
            >
              <span className="text-lg font-bold text-white">{initials}</span>
            </div>
            <p className="text-sm font-medium text-foreground">{user.name}</p>
            <p className="mt-1 max-w-[200px] text-xs text-muted-foreground">
              Say hi! Messages are delivered in real time.
            </p>
          </div>
        )}

        {messages.map((msg) => {
          const isSelf = msg.sender_id === sessionId;
          return (
            <div
              key={msg.id}
              className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[75%] rounded-2xl px-4 py-2.5 ${
                  isSelf
                    ? 'bg-primary text-primary-foreground rounded-br-md'
                    : 'bg-secondary text-foreground rounded-bl-md'
                }`}
              >
                <p className="text-sm leading-relaxed" data-selectable="true">
                  {msg.content}
                </p>
                <p
                  className={`mt-1 text-[10px] ${
                    isSelf ? 'text-primary-foreground/60' : 'text-muted-foreground'
                  }`}
                >
                  {formatTime(msg.created_at)}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Input */}
      <div className="border-t border-border/50 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSend();
            }}
            placeholder="Message..."
            className="flex-1 rounded-full border border-border/50 bg-background/60 px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            data-selectable="true"
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || sending}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/20 transition-all active:scale-90 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
