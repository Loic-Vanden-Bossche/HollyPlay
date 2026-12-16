import { z } from 'zod';
export const claimSchema = z.object({
  id: z.string().min(1).max(128),
  acceptShared: z.boolean().optional(),
});
export const accessChangeSchema = z.object({
  id: z.number().int().positive(),
  status: z.enum(['active', 'blocked']),
});
export const libraryItem = z.object({
  id: z.string(),
  title: z.string(),
  installed: z.boolean(),
  playable: z.boolean(),
  lastPlayed: z.number().optional(),
  catalogRank: z.number().int().nonnegative().optional(),
});
export type LibraryItem = z.infer<typeof libraryItem>;
export type AccessChange = z.infer<typeof accessChangeSchema>;

const id = z.number().int().positive();
const timestamp = z.number().int().nonnegative();
export const snapshotSchema = z.object({
  users: z.array(
    z.object({
      id,
      sub: z.string().min(1),
      email: z.string().min(1),
      status: z.enum(['pending', 'active', 'blocked']),
      admin: z.union([z.literal(1), z.literal(0)]).transform(Boolean),
      profile: z.string().regex(/^[a-f0-9]{32}$/),
      created: timestamp,
    }),
  ),
  played: z.array(z.object({ uid: id, game: z.string(), at: timestamp })),
  events: z.array(
    z.object({ actor: id.nullable(), action: z.string(), target: id.nullable(), at: timestamp }),
  ),
});
