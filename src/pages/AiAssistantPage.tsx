import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Sparkles, 
  Send, 
  Bot, 
  User, 
  RefreshCw, 
  AlertTriangle, 
  TrendingUp, 
  ShoppingBag, 
  CheckCircle2, 
  HelpCircle,
  MessageSquare,
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { toast } from 'sonner';

interface Message {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  groundingSummary?: {
    productsCount: number;
    recommendationsCount: number;
    activeOrdersCount: number;
  };
}

const SUGGESTED_PROMPTS = [
  "Which products are running low on stock?",
  "Which products have the highest sales velocity?",
  "Why is this product recommended for reorder?",
  "What should I review before placing my next order?",
  "Summarize this month's sales performance.",
  "How much stock is currently incoming?"
];

export default function AiAssistantPage() {
  const { shop, profile } = useAuth();
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      sender: 'assistant',
      text: `Hello ${profile?.name || 'Owner'}! I am your KiranaReorderAgent AI Assistant. I am securely grounded in your shop's actual catalog, stock levels, sales records, and purchase orders. How can I help you optimize your inventory today?`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorState, setErrorState] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  const handleSendMessage = async (textToSend?: string) => {
    const text = textToSend || inputValue;
    if (!text.trim() || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      sender: 'user',
      text: text.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMessage]);
    if (!textToSend) setInputValue('');
    setIsLoading(true);
    setErrorState(null);

    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error("User not authenticated");
      }
      const token = await currentUser.getIdToken();

      const res = await fetch("/api/ai/assistant", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ message: text })
      });

      const rawText = await res.text();
      const contentType = res.headers.get("content-type") || "";
      let data: any = null;

      if (contentType.includes("application/json") || rawText.trim().startsWith("{")) {
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(`Invalid response format from AI Assistant (HTTP ${res.status}).`);
        }
      } else {
        throw new Error(
          res.status >= 500
            ? `AI Assistant server returned an error page (HTTP ${res.status}). Please retry in a moment.`
            : "AI Assistant API returned an unexpected HTML response instead of JSON. Please refresh or ensure the backend server is running."
        );
      }

      if (!res.ok) {
        throw new Error(data?.error || `Failed to get response from AI assistant (HTTP ${res.status})`);
      }

      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: data.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        groundingSummary: data.groundingSummary
      };

      setMessages(prev => [...prev, assistantMessage]);
    } catch (err: any) {
      console.error("AI Assistant chat error:", err);
      setErrorState(err.message || "Failed to communicate with AI Assistant.");
      toast.error(err.message || "Failed to communicate with AI Assistant.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearChat = () => {
    setMessages([
      {
        id: '1',
        sender: 'assistant',
        text: `Chat history cleared. How else can I assist with your inventory today?`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);
    setErrorState(null);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Header Banner */}
      <div className="bg-white/80 backdrop-blur-xl rounded-3xl p-6 md:p-8 shadow-sm border border-white/60 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-teal-600 to-emerald-500 shadow-md flex items-center justify-center text-white">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold font-sans text-slate-900">AI Inventory Assistant</h1>
              <p className="text-xs text-slate-500 font-mono">Grounded intelligence for {shop?.shopName || 'Retail Shop'}</p>
            </div>
          </div>
          <p className="text-sm text-slate-600 max-w-2xl">
            Ask questions about your low stock, sales velocity, reorder recommendations, and supplier purchase orders. All answers are grounded strictly in your actual shop data.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={handleClearChat}
            className="rounded-xl border-slate-200 text-slate-700 hover:bg-slate-50 text-xs h-10 gap-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Clear Chat
          </Button>
        </div>
      </div>

      {/* Main Chat Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Sidebar with suggested prompts */}
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-white/70 backdrop-blur-md rounded-2xl p-5 border border-white/60 shadow-sm space-y-3">
            <h3 className="text-xs font-bold font-mono text-slate-500 uppercase tracking-wider flex items-center gap-2">
              <HelpCircle className="w-3.5 h-3.5 text-teal-600" />
              Suggested Questions
            </h3>
            <div className="space-y-2">
              {SUGGESTED_PROMPTS.map((prompt, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSendMessage(prompt)}
                  disabled={isLoading}
                  className="w-full text-left text-xs bg-white/60 hover:bg-teal-50/80 hover:border-teal-200 text-slate-700 p-2.5 rounded-xl border border-slate-100 transition-all duration-200 flex items-center justify-between group disabled:opacity-50"
                >
                  <span className="line-clamp-2">{prompt}</span>
                  <ArrowRight className="w-3 h-3 text-slate-400 group-hover:text-teal-600 shrink-0 ml-1 transition-transform group-hover:translate-x-0.5" />
                </button>
              ))}
            </div>
          </div>

          <div className="bg-teal-900/5 backdrop-blur-md rounded-2xl p-5 border border-teal-900/10 text-slate-700 space-y-2">
            <h4 className="text-xs font-bold font-mono text-teal-900 uppercase tracking-wider flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-teal-700" />
              Strict AI Boundaries
            </h4>
            <p className="text-[11px] leading-relaxed text-slate-600">
              Gemini acts solely as an explanatory and conversational layer. It never independently calculates stock formulas or executes business transactions (such as approving POs or updating inventory).
            </p>
          </div>
        </div>

        {/* Chat Conversation Area */}
        <div className="lg:col-span-3 bg-white/90 backdrop-blur-xl rounded-3xl border border-white/80 shadow-sm flex flex-col h-[650px]">
          {/* Messages Container */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start gap-3 ${msg.sender === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
              >
                <div className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
                  msg.sender === 'user' 
                    ? 'bg-slate-900 text-white' 
                    : 'bg-gradient-to-tr from-teal-600 to-emerald-500 text-white'
                }`}>
                  {msg.sender === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                </div>

                <div className={`max-w-[80%] rounded-3xl p-4 space-y-2 shadow-sm ${
                  msg.sender === 'user'
                    ? 'bg-slate-900 text-white rounded-tr-none'
                    : 'bg-slate-100/90 text-slate-900 rounded-tl-none border border-slate-200/60'
                }`}>
                  <div className="flex items-center justify-between gap-4 mb-1">
                    <span className={`text-[10px] font-mono font-semibold uppercase tracking-wider ${
                      msg.sender === 'user' ? 'text-slate-400' : 'text-slate-500'
                    }`}>
                      {msg.sender === 'user' ? 'You' : 'Kirana Agent AI'}
                    </span>
                    <span className={`text-[10px] font-mono ${
                      msg.sender === 'user' ? 'text-slate-400' : 'text-slate-400'
                    }`}>
                      {msg.timestamp}
                    </span>
                  </div>

                  <p className="text-sm whitespace-pre-wrap leading-relaxed">
                    {msg.text}
                  </p>

                  {msg.groundingSummary && (
                    <div className="mt-3 pt-3 border-t border-slate-200/60 flex flex-wrap gap-3 text-[10px] font-mono text-slate-500">
                      <span className="bg-white/80 px-2 py-1 rounded-lg border border-slate-200">
                        📦 Products: {msg.groundingSummary.productsCount}
                      </span>
                      <span className="bg-white/80 px-2 py-1 rounded-lg border border-slate-200">
                        ⚡ Recommendations: {msg.groundingSummary.recommendationsCount}
                      </span>
                      <span className="bg-white/80 px-2 py-1 rounded-lg border border-slate-200">
                        🛒 Active POs: {msg.groundingSummary.activeOrdersCount}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-teal-600 to-emerald-500 text-white flex items-center justify-center shrink-0 shadow-sm animate-pulse">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="bg-slate-100/90 text-slate-600 rounded-3xl rounded-tl-none p-4 border border-slate-200/60 flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-teal-600 animate-bounce" />
                  <div className="w-2 h-2 rounded-full bg-teal-600 animate-bounce [animation-delay:0.2s]" />
                  <div className="w-2 h-2 rounded-full bg-teal-600 animate-bounce [animation-delay:0.4s]" />
                  <span className="text-xs font-mono text-slate-500 ml-2">Analyzing shop data & grounding response...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Error Banner if any */}
          {errorState && (
            <div className="px-6 py-2 bg-rose-50 border-t border-rose-100 text-rose-700 text-xs flex items-center justify-between">
              <span>{errorState}</span>
              <button onClick={() => setErrorState(null)} className="font-bold hover:underline">Dismiss</button>
            </div>
          )}

          {/* Input Footer */}
          <div className="p-4 border-t border-slate-100 bg-white/50 backdrop-blur-md rounded-b-3xl">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-3"
            >
              <Input
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Ask about inventory, sales trends, reorders, or suppliers..."
                disabled={isLoading}
                className="flex-1 bg-white/80 border-slate-200 rounded-2xl h-12 text-sm px-4 focus-visible:ring-teal-500"
              />
              <Button
                type="submit"
                disabled={isLoading || !inputValue.trim()}
                className="h-12 px-6 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold shadow-md shadow-teal-600/20 gap-2 shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
