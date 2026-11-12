import React, { useState, useEffect, useRef } from "react";
import { X, Shield, ShieldAlert, Globe, Wifi, Trash2, Cpu, Play, Pause, SkipForward, SkipBack, Send, MessageCircle, RefreshCw, CheckCircle2 } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface SandboxProps {
  onClose: () => void;
}

export default function AppSandboxOverlay() {
  const [activeApp, setActiveApp] = useState<{ id: string; name: string; icon: string } | null>(null);

  // Capture the global tonygists_launch_app event
  useEffect(() => {
    const handleLaunch = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail) {
        setActiveApp(customEvent.detail);
      }
    };

    window.addEventListener("tonygists_launch_app", handleLaunch);
    return () => window.removeEventListener("tonygists_launch_app", handleLaunch);
  }, []);

  if (!activeApp) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 animate-fade-in" id="app-sandbox-root">
      {/* Container simulating a sleek premium smartphone */}
      <div className="relative w-full max-w-sm h-[85vh] bg-[#0F172A] border-[8px] border-slate-800 rounded-[45px] shadow-2xl flex flex-col overflow-hidden text-white" id="phone-chassis">
        {/* Dynamic Notch */}
        <div className="absolute top-2 left-1/2 transform -translate-x-1/2 h-5 w-28 bg-black rounded-full z-40 flex items-center justify-center">
          <div className="h-1.5 w-1.5 bg-neutral-900 rounded-full mr-12" />
          <div className="h-1.5 w-8 bg-neutral-900 rounded-full" />
        </div>

        {/* Status Bar */}
        <div className="px-6 pt-5 pb-2 flex justify-between items-center text-[10px] text-slate-400 font-bold z-30 select-none">
          <span>9:41 AM</span>
          <div className="flex items-center gap-1.5">
            <Wifi className="h-3 w-3" />
            <span className="bg-slate-800 px-1 py-0.5 rounded text-[8px]">5G</span>
          </div>
        </div>

        {/* Dynamic Header Close */}
        <div className="absolute top-12 right-6 z-40">
          <button
            onClick={() => setActiveApp(null)}
            className="p-1.5 rounded-full bg-slate-900/60 hover:bg-slate-950 text-slate-300 hover:text-white transition-colors"
            title="Exit App"
            id="sandbox-close-btn"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* App Content Frame */}
        <div className="flex-1 overflow-y-auto px-4 pb-6 pt-2 flex flex-col" id="phone-app-content">
          {activeApp.id.includes("vpn") ? (
            <VpnSandbox appName={activeApp.name} />
          ) : activeApp.id.includes("media") || activeApp.id.includes("music") ? (
            <MusicSandbox appName={activeApp.name} />
          ) : activeApp.id.includes("cleaner") ? (
            <CleanerSandbox appName={activeApp.name} />
          ) : activeApp.id.includes("chat") ? (
            <ChatifySandbox appName={activeApp.name} />
          ) : (
            <DefaultSandbox app={activeApp} />
          )}
        </div>

        {/* Android Navigation Gesture Pill */}
        <div className="h-4 flex items-center justify-center pb-2 z-30 select-none">
          <div className="w-24 h-1 bg-slate-700/80 rounded-full" />
        </div>
      </div>
    </div>
  );
}

/* 1. SECURE VPN SANDBOX */
function VpnSandbox({ appName }: { appName: string }) {
  const [isConnected, setIsConnected] = useState(false);
  const [activeLocation, setActiveLocation] = useState("United States - New York");
  const [ping, setPing] = useState(14);
  const [trafficIn, setTrafficIn] = useState(0);
  const [trafficOut, setTrafficOut] = useState(0);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isConnected) {
      interval = setInterval(() => {
        setTrafficIn((prev) => +(prev + Math.random() * 5).toFixed(1));
        setTrafficOut((prev) => +(prev + Math.random() * 2).toFixed(1));
        setPing(Math.floor(12 + Math.random() * 6));
      }, 1000);
    } else {
      setTrafficIn(0);
      setTrafficOut(0);
    }
    return () => clearInterval(interval);
  }, [isConnected]);

  return (
    <div className="flex-1 flex flex-col items-center justify-between py-6 space-y-6" id="vpn-sandbox">
      <div className="text-center space-y-1">
        <h3 className="text-base font-black tracking-tight">{appName}</h3>
        <span className="text-[10px] text-indigo-400 font-bold uppercase tracking-wider">Military-Grade Tunnel</span>
      </div>

      {/* Main Connection Switcher */}
      <div className="flex flex-col items-center justify-center space-y-4">
        <button
          onClick={() => setIsConnected(!isConnected)}
          className={`h-36 w-36 rounded-full flex flex-col items-center justify-center transition-all duration-500 shadow-2xl relative select-none ${
            isConnected
              ? "bg-emerald-500/20 border-4 border-emerald-500 text-emerald-400 shadow-emerald-500/10"
              : "bg-slate-800 border-4 border-slate-700 text-slate-400"
          }`}
          id="vpn-toggle-button"
        >
          {isConnected && (
            <motion.div
              animate={{ scale: [1, 1.3, 1] }}
              transition={{ repeat: Infinity, duration: 2 }}
              className="absolute inset-0 bg-emerald-500/5 rounded-full"
            />
          )}
          <Globe className={`h-12 w-12 transition-transform duration-500 ${isConnected ? "rotate-45" : ""}`} />
          <span className="text-[11px] font-black uppercase tracking-wider mt-3">
            {isConnected ? "Connected" : "Disconnected"}
          </span>
        </button>

        <span className="text-[10px] text-slate-400">
          IP Address: <span className="font-mono">{isConnected ? "185.220.101.5" : "197.210.64.12"}</span>
        </span>
      </div>

      {/* Stats Board */}
      <div className="w-full bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 grid grid-cols-3 gap-2 text-center">
        <div className="space-y-0.5">
          <span className="text-[9px] text-slate-500 font-bold block uppercase">Ping</span>
          <span className="text-xs font-black font-mono text-indigo-400">{isConnected ? `${ping} ms` : "--"}</span>
        </div>
        <div className="space-y-0.5">
          <span className="text-[9px] text-slate-500 font-bold block uppercase">Download</span>
          <span className="text-xs font-black font-mono text-emerald-400">{isConnected ? `${trafficIn} MB/s` : "0.0"}</span>
        </div>
        <div className="space-y-0.5">
          <span className="text-[9px] text-slate-500 font-bold block uppercase">Upload</span>
          <span className="text-xs font-black font-mono text-cyan-400">{isConnected ? `${trafficOut} MB/s` : "0.0"}</span>
        </div>
      </div>

      {/* Server selector */}
      <div className="w-full bg-slate-900/40 p-3 rounded-xl border border-slate-800/50 flex justify-between items-center text-xs">
        <span className="text-slate-400">Active Gateway</span>
        <select
          value={activeLocation}
          onChange={(e) => setActiveLocation(e.target.value)}
          className="bg-transparent text-indigo-400 font-bold outline-none border-none text-right cursor-pointer"
        >
          <option value="United States - New York" className="bg-slate-900">US East (NY)</option>
          <option value="United Kingdom - London" className="bg-slate-900">UK (London)</option>
          <option value="Germany - Frankfurt" className="bg-slate-900">Germany (Frankfurt)</option>
          <option value="Japan - Tokyo" className="bg-slate-900">Japan (Tokyo)</option>
        </select>
      </div>
    </div>
  );
}

/* 2. RETRO MUSIC SANDBOX */
function MusicSandbox({ appName }: { appName: string }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTrack, setCurrentTrack] = useState({ title: "Synthesized Nostalgia", artist: "Retro Boy", duration: "3:42" });
  const [trackProgress, setTrackProgress] = useState(42); // percent

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isPlaying) {
      timer = setInterval(() => {
        setTrackProgress((prev) => (prev >= 100 ? 0 : prev + 1));
      }, 800);
    }
    return () => clearInterval(timer);
  }, [isPlaying]);

  const playlist = [
    { title: "Synthesized Nostalgia", artist: "Retro Boy", duration: "3:42" },
    { title: "Cyber Horizon", artist: "Neon Rider", duration: "4:05" },
    { title: "Sunset Drive", artist: "Sunset Kid", duration: "2:58" },
  ];

  const handleNext = () => {
    const idx = playlist.findIndex(t => t.title === currentTrack.title);
    const nextIdx = (idx + 1) % playlist.length;
    setCurrentTrack(playlist[nextIdx]);
    setTrackProgress(0);
  };

  const handlePrev = () => {
    const idx = playlist.findIndex(t => t.title === currentTrack.title);
    const prevIdx = (idx - 1 + playlist.length) % playlist.length;
    setCurrentTrack(playlist[prevIdx]);
    setTrackProgress(0);
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-between py-6 space-y-6" id="music-sandbox">
      <div className="text-center space-y-1">
        <h3 className="text-base font-black tracking-tight">{appName}</h3>
        <span className="text-[10px] text-pink-400 font-bold uppercase tracking-wider">Bit-Perfect Media Player</span>
      </div>

      {/* Rotating Vinyl/Album art */}
      <div className="relative h-44 w-44 rounded-full bg-slate-900 border-4 border-slate-800 shadow-2xl flex items-center justify-center select-none">
        <div className={`h-40 w-40 rounded-full overflow-hidden bg-gradient-to-tr from-pink-500 via-purple-600 to-indigo-500 flex items-center justify-center ${isPlaying ? "animate-spin" : ""}`} style={{ animationDuration: "12s" }}>
          {/* Cover center hole */}
          <div className="h-10 w-10 bg-slate-950 rounded-full border border-slate-900 flex items-center justify-center">
            <div className="h-3 w-3 bg-white rounded-full" />
          </div>
        </div>
        {/* Play indicator line */}
        <div className="absolute top-0 right-4 h-16 w-1 bg-white/20 origin-top rotate-[30deg]" />
      </div>

      {/* Track details */}
      <div className="text-center space-y-1">
        <h4 className="text-sm font-black line-clamp-1">{currentTrack.title}</h4>
        <p className="text-[11px] text-slate-400 font-semibold">{currentTrack.artist}</p>
      </div>

      {/* Progress slider */}
      <div className="w-full space-y-1.5 px-2">
        <div className="h-1 bg-slate-800 rounded-full overflow-hidden relative">
          <div className="h-full bg-pink-500 transition-all duration-300" style={{ width: `${trackProgress}%` }} />
        </div>
        <div className="flex justify-between text-[9px] font-mono text-slate-500">
          <span>0:54</span>
          <span>{currentTrack.duration}</span>
        </div>
      </div>

      {/* Audio controls */}
      <div className="flex items-center gap-6 justify-center">
        <button onClick={handlePrev} className="p-2 text-slate-400 hover:text-white transition-colors">
          <SkipBack className="h-5 w-5 fill-current" />
        </button>
        <button
          onClick={() => setIsPlaying(!isPlaying)}
          className="h-12 w-12 rounded-full bg-pink-500 hover:bg-pink-600 flex items-center justify-center text-white shadow-lg shadow-pink-500/20 active:scale-95 transition-all"
        >
          {isPlaying ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current ml-0.5" />}
        </button>
        <button onClick={handleNext} className="p-2 text-slate-400 hover:text-white transition-colors">
          <SkipForward className="h-5 w-5 fill-current" />
        </button>
      </div>
    </div>
  );
}

/* 3. CACHE CLEANER SANDBOX */
function CleanerSandbox({ appName }: { appName: string }) {
  const [cleaningState, setCleaningState] = useState<"idle" | "scanning" | "cleaning" | "done">("idle");
  const [junkSize, setJunkSize] = useState("1.84 GB");
  const [details, setDetails] = useState<string[]>([]);

  const startScan = () => {
    setCleaningState("scanning");
    setDetails([]);
    
    setTimeout(() => setDetails(p => [...p, "Scanning system caches..."]), 400);
    setTimeout(() => setDetails(p => [...p, "Analyzing duplicate thumbnail logs..."]), 800);
    setTimeout(() => setDetails(p => [...p, "Locating obsolete APK packages..."]), 1200);
    setTimeout(() => setDetails(p => [...p, "Junk scanning complete: Found 1.84 GB!"]), 1700);
  };

  const cleanJunk = () => {
    setCleaningState("cleaning");
    setTimeout(() => {
      setCleaningState("done");
      setJunkSize("0 MB");
    }, 2000);
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-between py-6 space-y-6" id="cleaner-sandbox">
      <div className="text-center space-y-1">
        <h3 className="text-base font-black tracking-tight">{appName}</h3>
        <span className="text-[10px] text-amber-400 font-bold uppercase tracking-wider">Device Space Optimizer</span>
      </div>

      {/* Circle gauge showing storage freed */}
      <div className="relative h-44 w-44 rounded-full border-4 border-slate-800 flex items-center justify-center bg-slate-900/40">
        <div className="text-center space-y-1">
          <Trash2 className="h-8 w-8 text-amber-500 mx-auto" />
          <h4 className="text-2xl font-black font-mono leading-none">{junkSize}</h4>
          <span className="text-[9px] uppercase tracking-wider text-slate-500 font-bold block">Junk Cache</span>
        </div>
      </div>

      {/* Terminal log panel */}
      <div className="w-full flex-1 bg-slate-950 rounded-xl p-3 border border-slate-850 font-mono text-[9px] text-slate-400 space-y-1 overflow-y-auto max-h-32 text-left">
        {cleaningState === "idle" && <span className="text-slate-550">Tap scan to analyze storage waste...</span>}
        {cleaningState === "scanning" && (
          <div className="space-y-1">
            {details.map((log, i) => (
              <div key={i} className="flex gap-1">
                <span className="text-amber-500">&gt;</span>
                <span>{log}</span>
              </div>
            ))}
            {details.length < 4 && (
              <div className="flex gap-1 items-center animate-pulse">
                <span className="text-amber-500">&gt;</span>
                <span className="bg-slate-700 h-2 w-16 rounded" />
              </div>
            )}
          </div>
        )}
        {cleaningState === "cleaning" && (
          <div className="space-y-1 text-amber-400 animate-pulse">
            <div>&gt; Purging log caches...</div>
            <div>&gt; Compacting SQLite databases...</div>
            <div>&gt; Releasing RAM swap files...</div>
          </div>
        )}
        {cleaningState === "done" && (
          <div className="space-y-1 text-emerald-400">
            <div className="flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>System cleaning finished successfully!</span>
            </div>
            <div>&gt; 1.84 GB of storage cache released.</div>
          </div>
        )}
      </div>

      {/* Footer trigger button */}
      <div className="w-full">
        {cleaningState === "idle" && (
          <button
            onClick={startScan}
            className="w-full py-3.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-xs uppercase tracking-wider shadow-lg shadow-amber-500/10 transition-all select-none active:scale-95"
          >
            Scan Junk Files
          </button>
        )}
        {cleaningState === "scanning" && (
          <button
            onClick={cleanJunk}
            disabled={details.length < 4}
            className={`w-full py-3.5 text-xs font-black rounded-xl uppercase tracking-wider transition-all select-none ${
              details.length < 4
                ? "bg-slate-800 text-slate-600 cursor-not-allowed"
                : "bg-amber-500 text-slate-950 hover:bg-amber-600 active:scale-95"
            }`}
          >
            Clean 1.84 GB Cache
          </button>
        )}
        {cleaningState === "cleaning" && (
          <button
            disabled
            className="w-full py-3.5 bg-slate-800 text-slate-500 text-xs font-bold rounded-xl flex items-center justify-center gap-2"
          >
            <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Cleaning...
          </button>
        )}
        {cleaningState === "done" && (
          <button
            onClick={() => {
              setCleaningState("idle");
              setJunkSize("1.84 GB");
              setDetails([]);
            }}
            className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs uppercase tracking-wider transition-all select-none"
          >
            Scan Again
          </button>
        )}
      </div>
    </div>
  );
}

/* 4. CHATIFY MESSENGER SANDBOX */
function ChatifySandbox({ appName }: { appName: string }) {
  const [messages, setMessages] = useState<{ sender: "user" | "bot"; text: string }[]>([
    { sender: "bot", text: "Hey! Welcome to Chatify! This app has end-to-end encrypted chats." },
    { sender: "bot", text: "Your messages are deleted from the server immediately after delivery! What's on your mind?" },
  ]);
  const [inputText, setInputText] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    const userMsg = inputText.trim();
    setMessages((p) => [...p, { sender: "user", text: userMsg }]);
    setInputText("");

    // Simulate auto-responses
    setTimeout(() => {
      let botResponse = "That sounds super awesome! End-to-end crypto locks are fully validated.";
      if (userMsg.toLowerCase().includes("hello") || userMsg.toLowerCase().includes("hi")) {
        botResponse = "Hey there! How is your app store download speed running?";
      } else if (userMsg.toLowerCase().includes("security") || userMsg.toLowerCase().includes("encrypt")) {
        botResponse = "Yes! All communications use the Signal Protocol for high cryptographic privacy.";
      }
      setMessages((p) => [...p, { sender: "bot", text: botResponse }]);
    }, 1000);
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-between py-4 space-y-4 h-full" id="chatify-sandbox">
      <div className="text-center space-y-0.5 border-b border-slate-800 w-full pb-3 shrink-0">
        <h3 className="text-base font-black tracking-tight">{appName}</h3>
        <div className="flex items-center gap-1 justify-center">
          <span className="h-1.5 w-1.5 bg-emerald-500 rounded-full animate-ping" />
          <span className="text-[8px] text-emerald-400 font-bold uppercase tracking-wider">E2E Secure Chat</span>
        </div>
      </div>

      {/* Chat messages viewport */}
      <div
        ref={scrollRef}
        className="w-full flex-1 overflow-y-auto space-y-3 px-1 text-xs text-left max-h-[48vh]"
        id="chat-viewport"
      >
        {messages.map((m, i) => (
          <div
            key={i}
            className={`max-w-[80%] rounded-2xl px-3 py-2.5 leading-relaxed ${
              m.sender === "user"
                ? "bg-indigo-650 text-white ml-auto rounded-tr-none"
                : "bg-slate-800/80 text-slate-100 mr-auto rounded-tl-none"
            }`}
          >
            <p>{m.text}</p>
          </div>
        ))}
      </div>

      {/* Input row */}
      <form onSubmit={handleSend} className="w-full flex gap-1.5 shrink-0" id="chat-input-form">
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Secure messaging..."
          className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          className="p-2.5 bg-indigo-650 hover:bg-indigo-600 rounded-xl text-white hover:shadow-md transition-all active:scale-95"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}

/* 5. DEFAULT APP SANDBOX FALLBACK */
function DefaultSandbox({ app }: { app: { id: string; name: string; icon: string } }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center py-10 space-y-6 text-center" id="default-sandbox">
      <img src={app.icon || "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=100&auto=format&fit=crop&q=60"} alt={app.name} className="h-20 w-20 rounded-[22px] shadow-lg border border-slate-800 bg-slate-900 p-2 shrink-0" />
      <div className="space-y-1.5">
        <h3 className="text-lg font-black tracking-tight">{app.name}</h3>
        <p className="text-xs text-slate-400 max-w-[200px] mx-auto">
          This premium Android app is launched on our simulated device running live client bytecode optimization.
        </p>
      </div>

      <div className="bg-slate-900/60 p-4 border border-slate-800 rounded-2xl w-full text-left space-y-2.5 text-xs">
        <h5 className="font-bold text-indigo-400">Sandbox Diagnostics</h5>
        <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-slate-400">
          <div>Status: <span className="text-emerald-400 font-bold">ACTIVE</span></div>
          <div>Memory: <span className="text-white">42 MB</span></div>
          <div>Package: <span className="text-white">com.tonygists.{app.id.substring(0, 10)}</span></div>
          <div>FPS: <span className="text-white">60.0 hz</span></div>
        </div>
      </div>

      <div className="flex items-center gap-2 bg-indigo-950/40 border border-indigo-900/40 px-4 py-2.5 rounded-xl text-[10px] text-indigo-400 font-bold">
        <Shield className="h-4 w-4 shrink-0" />
        Verified Google Play Protect signature
      </div>
    </div>
  );
}
