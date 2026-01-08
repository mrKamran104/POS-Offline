-- Add developer footer HTML column to about_settings table
ALTER TABLE public.about_settings 
ADD COLUMN developer_footer_html TEXT DEFAULT NULL;