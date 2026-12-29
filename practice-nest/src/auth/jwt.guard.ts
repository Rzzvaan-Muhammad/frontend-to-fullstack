import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { verifyAccessToken } from './jwt';

/** L19 (given): reads "Authorization: Bearer <access token>", verifies it, and puts { id, email } on req.user. */
@Injectable()
export class JwtGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const m = String(req.headers.authorization ?? '').match(/^Bearer (.+)$/);
    const claims = m ? verifyAccessToken(m[1]) : null;
    if (!claims) throw new UnauthorizedException('missing or invalid access token');
    req.user = { id: claims.sub, email: claims.email };
    return true;
  }
}
