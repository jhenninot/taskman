import { Router } from 'express';
import { apiTokenStore } from '../apiTokens.js';
import { HttpError, notFound, parseId } from '../validate.js';

/** Token management needs a real login session: a token cannot mint or list tokens. */
export function tokenRoutes(db) {
  const router = Router();
  const tokens = apiTokenStore(db);

  router.use((req, _res, next) => {
    if (req.authToken) throw new HttpError(403, 'Gestion des jetons réservée à une session ouverte dans l\'appli.');
    next();
  });

  router.get('/', (req, res) => res.json(tokens.list(req.user.id)));

  router.post('/', (req, res) => {
    const { id, token } = tokens.create(req.user.id, req.body?.name);
    const created = tokens.list(req.user.id).find((t) => t.id === id);
    res.status(201).json({ ...created, token });
  });

  router.delete('/:id', (req, res) => {
    if (!tokens.revoke(req.user.id, parseId(req.params.id))) throw notFound('Jeton introuvable.');
    res.status(204).end();
  });

  return router;
}
