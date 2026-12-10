import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Post,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/pipes/zod.pipe';
import { AuthErrors } from './auth.errors';
import { type AuthRequest, GuestAllowed, Public } from './auth.guards';
import {
  GuestHistoryService,
  type HistoryOwner,
} from './guest-history.service';
import { GuestPromotionService } from './guest-promotion.service';
import {
  GUEST_TOKEN_HEADER,
  GuestSessionsService,
} from './guest-sessions.service';

const bookingIntentSchema = z.strictObject({
  doctorId: z.uuid(),
  clinicId: z.uuid(),
  startsAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value).toISOString()),
});

@Controller('api/auth/guest')
export class GuestController {
  constructor(
    private readonly guests: GuestSessionsService,
    private readonly history: GuestHistoryService,
    private readonly promotion: GuestPromotionService,
  ) {}

  @Post()
  @Public()
  @Header('Cache-Control', 'no-store')
  start(@Headers(GUEST_TOKEN_HEADER) previousToken?: string) {
    return this.guests.start(previousToken);
  }

  @Post('claim')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async claim(
    @Req() request: AuthRequest,
    @Headers(GUEST_TOKEN_HEADER) guestToken?: string,
  ) {
    if (!request.user?.emailVerified) throw AuthErrors.unauthenticated();
    const resume = await this.promotion.claimForPatient(
      request.user.userId,
      guestToken,
    );
    return { bookingResume: resume ?? null };
  }

  @Put('booking-intent')
  @GuestAllowed()
  @Header('Cache-Control', 'no-store')
  saveBookingIntent(
    @Req() request: AuthRequest,
    @Body(new ZodValidationPipe(bookingIntentSchema))
    intent: z.output<typeof bookingIntentSchema>,
  ) {
    if (!request.guest) throw AuthErrors.invalidGuestSession();
    return this.guests.saveBookingIntent(request.guest.id, intent);
  }

  @Get('history')
  @GuestAllowed()
  @Header('Cache-Control', 'no-store')
  readHistory(@Req() request: AuthRequest) {
    return this.history.read(historyOwner(request));
  }

  @Get('history/conversations/:id')
  @GuestAllowed()
  @Header('Cache-Control', 'no-store')
  async readConversation(
    @Req() request: AuthRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const conversation = await this.history.readConversation(
      historyOwner(request),
      id,
    );
    if (!conversation) throw AuthErrors.conversationNotFound();
    return conversation;
  }
}

function historyOwner(request: AuthRequest): HistoryOwner {
  if (request.user?.emailVerified) return { userId: request.user.userId };
  if (request.guest) return { guestId: request.guest.id };
  throw AuthErrors.unauthenticated();
}
