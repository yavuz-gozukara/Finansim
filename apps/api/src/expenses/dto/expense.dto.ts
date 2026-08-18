import {
  IsString,
  IsNotEmpty,
  IsInt,
  Min,
  IsArray,
  ArrayMinSize,
  IsOptional,
  MaxLength,
} from 'class-validator';

export class CreateExpenseDto {
  @IsString()
  @IsNotEmpty({ message: 'Harcama başlığı boş bırakılamaz.' })
  @MaxLength(200)
  title: string;

  @IsInt({ message: 'Tutar kuruş cinsinden tam sayı olmalıdır.' })
  @Min(1, { message: 'Tutar en az 1 kuruş olmalıdır.' })
  amountMinorUnits: number; // Kuruş cinsinden

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'En az bir katılımcı seçilmelidir.' })
  @IsString({ each: true })
  participantIds: string[]; // Ödeyen dahil olmalı
}

export class UpdateExpenseDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  amountMinorUnits?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  participantIds?: string[];
}
