import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.isValidObjectId(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Activity data is required');
  const body = input as Record<string, unknown>;
  if (!isObjectId(body.userId) || !isObjectId(body.teamId)) {
    throw httpError(400, 'A valid userId and teamId are required');
  }
  if (typeof body.type !== 'string' || !body.type.trim()) throw httpError(400, 'Activity type is required');
  if (typeof body.minutes !== 'number' || !Number.isFinite(body.minutes) || body.minutes <= 0) {
    throw httpError(400, 'Minutes must be a positive number');
  }
  const [user, team] = await Promise.all([
    User.findById(body.userId),
    Team.findById(body.teamId),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');

  return Activity.create({
    user: user._id,
    team: team._id,
    type: body.type.trim(),
    minutes: body.minutes,
    points: body.minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Team data is required');
  const body = input as Record<string, unknown>;
  if (typeof body.name !== 'string' || !body.name.trim()) throw httpError(400, 'Team name is required');
  if (typeof body.mascot !== 'string' || !body.mascot.trim()) throw httpError(400, 'Team mascot is required');

  const members = Array.isArray(body.members)
    ? body.members.filter((member): member is string => isObjectId(member))
    : [];
  if (Array.isArray(body.members) && members.length !== body.members.length) {
    throw httpError(400, 'Team members must be valid user IDs');
  }
  if (members.length) {
    const memberCount = await User.countDocuments({ _id: { $in: members } });
    if (memberCount !== members.length) throw httpError(404, 'One or more team members were not found');
  }
  const team = await Team.create({ name: body.name.trim(), mascot: body.mascot.trim(), members });
  if (members.length) await User.updateMany({ _id: { $in: members } }, { $set: { team: team._id } });
  return team;
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
  ]);
  const teamIds = totals.map((entry) => entry._id);
  const teams = await Team.find({ _id: { $in: teamIds } }).lean();
  const teamNames = new Map(teams.map((team) => [team._id.toString(), team.name]));
  return totals
    .map((entry) => ({
      teamName: teamNames.get(entry._id.toString()) ?? 'Unknown team',
      totalPoints: entry.totalPoints,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.teamName.localeCompare(b.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.toLowerCase().trim() });
  if (!user) throw httpError(404, 'User not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const focus = recentActivity?.type === 'run' || user.fitnessGoal === 'endurance'
    ? 'endurance'
    : user.fitnessGoal;
  const workout = await Workout.findOne({ focus }).lean();
  if (!workout) return [];
  const reason = recentActivity
    ? `Recommended for your ${recentActivity.type} activity and ${focus} focus`
    : `Recommended for your ${focus} fitness goal`;
  return [{ ...workout, reason }];
}

export { User };
