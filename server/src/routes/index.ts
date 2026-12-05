import type { FastifyInstance } from 'fastify';
import setup from './setup.js';
import auth from './auth.js';
import settings from './settings.js';
import members from './members.js';
import tasks from './tasks.js';
import chores from './chores.js';
import household from './household.js';
import meals from './meals.js';
import timers from './timers.js';
import calendar from './calendar.js';
import weather from './weather.js';
import photos from './photos.js';
import smarthome from './smarthome.js';
import system from './system.js';
import stream from './stream.js';

export async function registerRoutes(app: FastifyInstance) {
  for (const r of [setup, auth, settings, members, tasks, chores, household, meals, timers, calendar, weather, photos, smarthome, system, stream]) {
    await app.register(r);
  }
}
