import { Search, Bell, Menu, ExternalLink, CheckCheck } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Input } from "@/components/ui/Input"
import { useAuth } from "@/context/AuthContext"
import API from "@/services/api"

interface NotificationItem {
    id: string;
    title?: string;
    message: string;
    type: string;
    read: boolean;
    link?: string;
    created_at?: string;
}

export function Navbar({ onMenuClick }: { onMenuClick?: () => void }) {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const dropdownRef = useRef<HTMLDivElement>(null);

    const loadNotifications = useCallback(async () => {
        setLoading(true);
        try {
            const response = await API.get('/api/notifications');
            if (!response.data?.success) throw new Error('Notification request failed');
            setNotifications(response.data.data || []);
            setUnreadCount(Number(response.data.unreadCount) || 0);
            setError(false);
        } catch (requestError) {
            console.error('[Navbar] Unable to load notifications', requestError);
            setError(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { void loadNotifications(); }, [loadNotifications]);
    useEffect(() => {
        const close = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, []);

    const markAllRead = async () => {
        try {
            await API.patch('/api/notifications/read-all');
            setNotifications(items => items.map(item => ({ ...item, read: true })));
            setUnreadCount(0);
        } catch (requestError) {
            console.error('[Navbar] Unable to mark notifications read', requestError);
        }
    };

    const openNotification = async (notification: NotificationItem) => {
        if (!notification.read) {
            try {
                await API.patch(`/api/notifications/${notification.id}/read`);
                setNotifications(items => items.map(item => item.id === notification.id ? { ...item, read: true } : item));
                setUnreadCount(count => Math.max(0, count - 1));
            } catch (requestError) {
                console.error('[Navbar] Unable to mark notification read', requestError);
            }
        }
        if (notification.link) navigate(notification.link);
        else navigate('/notifications');
        setOpen(false);
    };
    
    return (
        <header className="h-24 px-6 md:px-12 flex items-center justify-between sticky top-0 z-30 bg-[#0B0F1A]/80 backdrop-blur-xl border-b border-white/[0.05]">
            <div className="flex items-center gap-6 flex-1">
                {/* Mobile Menu Toggle */}
                <button 
                    onClick={onMenuClick}
                    className="lg:hidden p-3 bg-white/[0.04] border border-white/[0.08] rounded-xl text-heaven-muted hover:text-primary transition-all shadow-glass"
                >
                    <Menu className="w-6 h-6" />
                </button>

                {/* Search - Hidden on Small Mobile */}
                <div className="w-full max-w-md group relative hidden sm:block">
                    <div className="relative">
                        <Search className="absolute left-6 top-1/2 -translate-y-1/2 w-4 h-4 text-heaven-muted group-focus-within:text-primary transition-colors duration-300" />
                        <Input
                            placeholder="Universal search..."
                            className="pl-14 h-12 bg-black/20 border-white/5 focus:bg-black/40 focus:border-primary/20 text-white placeholder:text-heaven-muted text-xs rounded-xl"
                        />
                    </div>
                </div>
            </div>

            <div className="flex items-center gap-4 sm:gap-8">
                {/* System Activity */}
                <div className="relative" ref={dropdownRef}>
                <button aria-label="Open notifications" aria-expanded={open} onClick={() => setOpen(value => !value)} className="p-3 rounded-xl text-heaven-muted hover:text-primary hover:bg-white/5 relative transition-all duration-300 group border border-transparent hover:border-primary/10">
                    <Bell className="w-5 h-5 relative z-10" />
                    {unreadCount > 0 && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 bg-primary rounded-full flex items-center justify-center text-[9px] font-bold text-white shadow-soft-glow">{unreadCount > 99 ? '99+' : unreadCount}</span>}
                </button>
                {open && <div className="absolute right-0 top-14 w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-[#111827] shadow-2xl overflow-hidden">
                    <div className="p-4 flex items-center justify-between border-b border-white/10">
                        <span className="text-xs font-bold uppercase tracking-widest text-white">Notifications</span>
                        <button onClick={() => void markAllRead()} disabled={unreadCount === 0} className="text-[10px] text-primary disabled:text-heaven-muted/40 flex items-center gap-1"><CheckCheck className="w-3 h-3" /> Mark read</button>
                    </div>
                    <div className="max-h-80 overflow-y-auto">
                        {loading && <p className="p-6 text-xs text-heaven-muted">Loading notifications…</p>}
                        {!loading && error && <div className="p-6 space-y-2"><p className="text-xs text-rose-300">Notifications could not be loaded.</p><button onClick={() => void loadNotifications()} className="text-[10px] text-primary">Try again</button></div>}
                        {!loading && !error && notifications.length === 0 && <p className="p-6 text-xs text-heaven-muted">You have no notifications.</p>}
                        {!loading && !error && notifications.map(notification => <button key={notification.id} onClick={() => void openNotification(notification)} className="w-full text-left p-4 border-b border-white/5 hover:bg-white/5 flex gap-3"><span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${notification.read ? 'bg-white/10' : 'bg-primary'}`} /><span className="min-w-0"><span className="block text-xs font-bold text-white truncate">{notification.title || notification.type}</span><span className="block text-xs text-heaven-muted mt-1 line-clamp-2">{notification.message}</span>{notification.link && <ExternalLink className="w-3 h-3 text-primary mt-2" />}</span></button>)}
                    </div>
                    <button onClick={() => { setOpen(false); navigate('/notifications'); }} className="w-full p-3 text-[10px] uppercase tracking-widest text-primary hover:bg-white/5">View notification history</button>
                </div>}
                </div>

                <div className="h-8 w-[1px] bg-white/5 hidden sm:block"></div>

                {/* User Identity */}
                <div className="flex items-center gap-4 cursor-pointer group">
                    <div className="text-right hidden md:block">
                        <p className="text-sm font-bold text-white tracking-tight group-hover:text-primary transition-colors">
                            {user?.name || 'Vanguard'}
                        </p>
                        <p className="text-[9px] text-primary font-bold uppercase tracking-[0.2em] mt-0.5 group-hover:opacity-100 opacity-60">
                            {user?.role || 'Creator'} Tier
                        </p>
                    </div>
                    <div className="w-10 h-10 sm:w-12 sm:h-12 bg-primary rounded-xl flex items-center justify-center text-white font-bold text-base transition-all duration-300 group-hover:scale-105 relative overflow-hidden">
                        <span className="relative z-10">{user?.name?.[0] || 'V'}</span>
                    </div>
                </div>
            </div>
        </header>
    );
}
