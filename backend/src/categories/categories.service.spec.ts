import { ConflictException, NotFoundException } from '@nestjs/common';
import { CategoriesService } from './categories.service';

describe('CategoriesService', () => {
  it('throws ConflictException when deleting a category that still has linked products', async () => {
    const categoryRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 'cat-1', name: 'Electronics' }),
      remove: jest.fn(),
    } as any;
    const productRepo = {
      count: jest.fn().mockResolvedValue(3),
    } as any;

    const service = new CategoriesService(categoryRepo, productRepo);

    await expect(service.remove('cat-1')).rejects.toThrow(ConflictException);
    expect(categoryRepo.remove).not.toHaveBeenCalled();
  });

  it('throws NotFoundException when deleting a missing category', async () => {
    const categoryRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      remove: jest.fn(),
    } as any;
    const productRepo = { count: jest.fn() } as any;

    const service = new CategoriesService(categoryRepo, productRepo);

    await expect(service.remove('missing')).rejects.toThrow(NotFoundException);
  });

  it('removes category when no products reference it', async () => {
    const category = { id: 'cat-2', name: 'Empty' };
    const categoryRepo = {
      findOne: jest.fn().mockResolvedValue(category),
      remove: jest.fn().mockResolvedValue(category),
    } as any;
    const productRepo = {
      count: jest.fn().mockResolvedValue(0),
    } as any;

    const service = new CategoriesService(categoryRepo, productRepo);
    await service.remove('cat-2');

    expect(categoryRepo.remove).toHaveBeenCalledWith(category);
  });
});
