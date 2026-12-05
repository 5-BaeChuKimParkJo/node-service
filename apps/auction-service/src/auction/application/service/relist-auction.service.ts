import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import type { User } from '@app/common/types/user';
import { AuctionRepositoryPort } from '../port/out/auction-repository.port';
import { AuctionFileStoragePort } from '../port/out/auction-file-storage-port';
import { TaxonomyUseCase } from '../../../taxonomy/application/port/in/taxonomy.use-case';
import { parseSellerAuctionChange } from '../../domain/model/seller-auction-policy';
import NewAuction from '../../domain/model/new-auction';
import { assertOwnedAuctionImageKey } from './auction-image-key';
@Injectable()
export class RelistAuctionService {
  constructor(
    private readonly repository: AuctionRepositoryPort,
    private readonly media: AuctionFileStoragePort,
    private readonly taxonomy: TaxonomyUseCase,
  ) {}
  private async source(user: User, id: string) {
    if (!['user', 'member'].includes(user.role)) throw new ForbiddenException();
    if (!z.string().uuid().safeParse(id).success) throw new BadRequestException();
    const source = await this.repository.findRelistSource(user.memberUuid, id);
    if (!source) throw new NotFoundException();
    return source;
  }
  async read(user: User, id: string) {
    const source = await this.source(user, id),
      command = source.command;
    return {
      auctionUuid: id,
      version: source.version,
      eligible: source.eligible,
      successorUuid: source.successorUuid,
      title: command.title,
      description: command.description,
      minimumBid: command.minimumBid.toString(),
      images: command.images.map((image) => ({ url: this.media.toFullUrl(image.key), order: image.order })),
    };
  }
  async create(user: User, id: string, body: unknown) {
    const source = await this.source(user, id);
    let edit;
    try {
      edit = parseSellerAuctionChange(body, 'update');
    } catch {
      throw new BadRequestException('Invalid relisting fields');
    }
    if (source.successorUuid) return { status: 'reused' as const, auctionUuid: source.successorUuid };
    if (!source.eligible || source.version !== edit.version)
      throw new ConflictException('Source changed or cannot be relisted');
    if (edit.startAt.getTime() < Date.now() + 3600000)
      throw new BadRequestException('Start must be at least one hour ahead');
    const command = {
      ...source.command,
      title: edit.title,
      description: edit.description,
      minimumBid: BigInt(edit.minimumBid),
      startAt: edit.startAt,
      endAt: edit.endAt,
    };
    await this.taxonomy.validateSelection(command.categoryId, command.tagIds);
    const keys = command.images.map((image) => image.key);
    keys.forEach((key) => assertOwnedAuctionImageKey(key, user.memberUuid));
    assertOwnedAuctionImageKey(command.thumbnailKey, user.memberUuid);
    if (!keys.includes(command.thumbnailKey)) throw new ConflictException('Source thumbnail unavailable');
    await Promise.all(keys.map((key) => this.media.checkFileExists({ key })));
    return this.repository.createRelistAuction(user.memberUuid, id, edit.version, new NewAuction(command, user));
  }
}
