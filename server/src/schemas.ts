import { z } from "zod";

export const cartIdSchema = z.string().uuid();
export const productIdSchema = z.coerce.number().int().positive();
export const orderIdSchema = z.string().uuid();

export const cartItemSchema = z
  .object({
    quantity: z.number().int().min(0).max(2_147_483_647),
  })
  .strict();

export const orderStatusSchema = z
  .object({
    status: z.enum(["confirmed", "cancelled"]),
  })
  .strict();

export const createOrderBodySchema = z.object({});
