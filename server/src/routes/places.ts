import { Router } from 'express';
import { z } from 'zod';
import { USER_PLACE_SOURCES } from '../db/models/UserPlace.js';
import { getScope } from '../db/scope.js';
import { authenticate } from '../middleware/auth.js';
import {
  createUserPlace,
  deleteUserPlace,
  listUserPlaces,
  searchPlaces,
  setDefaultUserPlace,
  updateUserPlace
} from '../services/weather.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ok } from '../utils/respond.js';

const router = Router();
router.use(authenticate);

const createPlaceSchema = z.object({
  label: z.string().trim().min(1, 'Place name is required'),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  source: z.enum(USER_PLACE_SOURCES).optional(),
  accuracy_m: z.coerce.number().min(0).nullable().optional(),
  is_default: z.boolean().optional()
});

const updatePlaceSchema = createPlaceSchema.partial();

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const results = await searchPlaces(q, scope.userId);
    ok(res, results);
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const places = await listUserPlaces(scope.userId, scope.farmId);
    ok(res, places);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = createPlaceSchema.parse(req.body);
    const place = await createUserPlace(scope.userId, scope.farmId, body);
    ok(res, place, undefined, 201);
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const body = updatePlaceSchema.parse(req.body);
    const place = await updateUserPlace(scope.userId, String(req.params.id ?? ''), body);
    ok(res, place);
  })
);

router.post(
  '/:id/default',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const place = await setDefaultUserPlace(scope.userId, String(req.params.id ?? ''));
    ok(res, place);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const scope = getScope(req);
    const result = await deleteUserPlace(scope.userId, String(req.params.id ?? ''));
    ok(res, result);
  })
);

export default router;
