import { Body, Controller, Get, Header, HttpCode, Param, Post } from '@nestjs/common';
import { JwtUser } from '@app/common/decorator/jwt-user.decorator';
import type { User } from '@app/common/types/user';
import { RelistAuctionService } from '../../../application/service/relist-auction.service';
@Controller({ path: 'auctions/:auctionUuid/seller/relist', version: '1' })
export class RelistAuctionController {
  constructor(private readonly auctions: RelistAuctionService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  read(@JwtUser() user: User, @Param('auctionUuid') id: string) {
    return this.auctions.read(user, id);
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  create(@JwtUser() user: User, @Param('auctionUuid') id: string, @Body() body: unknown) {
    return this.auctions.create(user, id, body);
  }
}
