import {
  IsString,
  IsOptional,
  MaxLength,
  Matches,
  IsUrl,
} from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  lastName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^TR[0-9]{24}$/, {
    message: 'IBAN formatı hatalı. Örnek: TR330006100519786457841326',
  })
  iban?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @IsUrl()
  avatarUrl?: string;
}
