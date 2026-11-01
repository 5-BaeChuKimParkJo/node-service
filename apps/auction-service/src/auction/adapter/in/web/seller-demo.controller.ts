import { Body, Controller, Get, Header, HttpCode, Post } from '@nestjs/common';
import { JwtUser } from '@app/common/decorator/jwt-user.decorator';
import type { User } from '@app/common/types/user';
import { SellerDemoService } from '../../../application/service/seller-demo.service';
@Controller({ path: 'auctions/seller-demo', version: '1' })
export class SellerDemoController {
  constructor(private readonly demos: SellerDemoService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  availability(@JwtUser() user: User) {
    return { available: this.demos.available(user) };
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  prepare(@JwtUser() user: User, @Body() body: unknown) {
    return this.demos.prepare(user, body);
  }
}
