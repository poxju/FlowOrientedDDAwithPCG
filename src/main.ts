import './ui/game.css';
import { Game } from './game/Game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hud    = document.getElementById('hud')         as HTMLDivElement;

const game = new Game(canvas, hud);
game.start();
