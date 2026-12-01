import React from 'react';
import { Loader2 } from 'lucide-react';

/* The ONE loading screen of the app. Signing in, loading the bills and loading the kitchen
   screen all show exactly this, so opening the app looks like a single loading step
   instead of two different screens one after the other. */
export default function AppLoader({ label }) {
    return (
        <div className="flex flex-col items-center justify-center h-screen gap-3 text-gray-500 bg-gray-50" role="status" aria-live="polite">
            <Loader2 size={28} className="animate-spin text-orange-400" />
            <div className="text-xl">{label}</div>
        </div>
    );
}
