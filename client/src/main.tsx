import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { connectBallpark, useBallpark } from './store';
import { playerObjects } from './scene/registry';
import { isFootball, SPORT } from './scene/sport';

document.title = SPORT.words.title;
if (isFootball) document.documentElement.dataset.sport = 'football';
connectBallpark();
// Dev-only handle for scripted screenshots and debugging.
if (import.meta.env.DEV) Object.assign(window, { __ballpark: useBallpark, __players: playerObjects });
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
