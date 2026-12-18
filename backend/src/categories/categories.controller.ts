import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/roles.enum';
import { CategoriesService, CategoryWithStats } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  findAll(): Promise<CategoryWithStats[]> {
    return this.categoriesService.findAll();
  }

  @Get(':id')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  findOne(@Param('id', new ParseUUIDPipe()) id: string): Promise<CategoryWithStats> {
    return this.categoriesService.findOne(id);
  }

  @Post()
  @Roles(Role.Admin, Role.Manager)
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateCategoryDto): Promise<CategoryWithStats> {
    return this.categoriesService.create(dto);
  }

  @Patch(':id')
  @Roles(Role.Admin, Role.Manager)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCategoryDto,
  ): Promise<CategoryWithStats> {
    return this.categoriesService.update(id, dto);
  }

  @Delete(':id')
  @Roles(Role.Admin)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.categoriesService.remove(id);
  }
}
